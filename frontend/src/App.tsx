import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { HubConnectionBuilder, HubConnectionState, LogLevel } from '@microsoft/signalr'
import { Capacitor } from '@capacitor/core'
import { Geolocation } from '@capacitor/geolocation'
import { MapContainer, Marker, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet'
import { divIcon } from 'leaflet'
import type { LatLngTuple } from 'leaflet'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5080'
const toCents = (amount: number) => Math.round((amount + Number.EPSILON) * 100)
const money = (amount: number) => new Intl.NumberFormat('es', { style: 'currency', currency: import.meta.env.VITE_CURRENCY || 'USD' }).format(toCents(amount) / 100)
const localDateTimeInput = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
const DEFAULT_MAP_CENTER: LatLngTuple = [4.5709, -74.2973]
const DELIVERY_PIN = divIcon({ className: 'location-map-pin delivery', html: '<span></span>', iconSize: [24, 32], iconAnchor: [12, 30] })
const RESTAURANT_PIN = divIcon({ className: 'location-map-pin restaurant', html: '<span></span>', iconSize: [24, 32], iconAnchor: [12, 30] })

type Role = 'Administrator' | 'Cashier' | 'Kitchen' | 'Manager' | 'Staff'
type OrderType = 'DineIn' | 'Takeaway' | 'Delivery' | 'QuickSale'
type Status = 'Pending' | 'Preparing' | 'Ready' | 'Served' | 'Completed' | 'Cancelled'
type Coordinates = { latitude: number; longitude: number }
type User = { token: string; username: string; role: Role; restaurantName: string; restaurantId: string; roleName?: string; permissions?: string[]; isPreview?: boolean }
type RoleRecord = { id: string; name: string; systemKey: 'Administrator' | 'Manager' | 'Cashier' | 'Kitchen' | null; permissions: string[]; members: number }
type StaffMember = { id: string; username: string; role: string; roleId: string | null; roleName: string; createdAt: string; isActive: boolean }
type MenuItem = { id: string; name: string; description: string; price: number; imageUrl: string | null; isAvailable: boolean }
type Category = { id: string; name: string; sortOrder: number; items: MenuItem[] }
type DiningTable = { id: string; name: string; seats: number; isActive: boolean; isOccupied: boolean; isVisibleInFloorPlan: boolean; x: number | null; y: number | null; shape: 'round' | 'square'; roomId: string | null; isManuallyOccupied: boolean; hasActiveOrder: boolean; isReserved: boolean; isReservationLocked?: boolean }
type TablePlacement = { x: number; y: number; shape: 'round' | 'square'; roomId: string | null }
type FloorShape = { id: string; kind: 'room' | 'wall' | 'rectangle' | 'circle' | 'triangle'; x: number; y: number; width: number; height: number; label: string | null; roomId: string | null; tableId?: string | null; seats?: number | null }
type EditableFigureKind = Extract<FloorShape['kind'], 'rectangle' | 'circle' | 'triangle'>
type MenuItemChanges = Partial<Pick<MenuItem, 'name' | 'description' | 'price' | 'imageUrl' | 'isAvailable'>> & { categoryId?: string }
type OrderLine = { menuItemId: string; name: string; quantity: number; unitPrice: number; notes: string }
type Order = { id: string; number: number; type: OrderType; tableId: string | null; status: Status; subtotal: number; discount: number; total: number; createdAt: string; items: OrderLine[]; customerName?: string | null; customerPhone?: string | null; fulfillmentDetails?: string; isPaid?: boolean; restaurantName?: string | null; deliveryLatitude?: number | null; deliveryLongitude?: number | null; restaurantLatitude?: number | null; restaurantLongitude?: number | null }
type Customer = { id: string; name: string; phone: string; createdAt: string; orderCount: number; lastOrderAt: string | null }
type PublicMenu = { restaurantName: string; address: string; latitude: number | null; longitude: number | null; categories: Category[] }
type CustomerSession = {
  token: string
  accountId: string
  email: string
  name: string
  phone: string
  city?: string | null
  department?: string | null
  country?: string | null
}
type CustomerRestaurant = { id: string; name: string; isListedInDirectory: boolean; address: string }
type PublicRestaurant = { id: string; name: string; address: string }
type CustomerReservation = { id: string; restaurantId: string; customerIdentityId: string | null; name: string; phone: string; requestedAt: string; partySize: number; notes: string; status: 'Pending' | 'Confirmed' | 'Declined' | 'Cancelled'; createdAt: string; tableId: string | null; tableName: string | null; restaurantName?: string | null; source?: 'Customer' | 'Staff'; contactEmail?: string | null }
type PublicTable = { id: string; name: string; seats: number; x: number | null; y: number | null; shape: 'round' | 'square'; roomId: string | null; isOccupied: boolean; isReservedAtTime?: boolean; isReservationLocked?: boolean }
type PublicFloorPlan = { objects: FloorShape[]; tables: PublicTable[] }
const CUSTOMER_SESSION_KEY = 'mesa-customer-session'
const PENDING_CUSTOMER_ORDER_PREFIX = 'mesa-pending-customer-order'
type Report = { date: string; orders: number; revenue: number; discounts: number; cash: number; card: number }
type CartLine = { item: MenuItem; quantity: number; notes: string }
type PendingPayment = { id: string; number: number; method: 'Cash' | 'Card'; restaurantId: string }

type PasswordInputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'>

function PasswordInput(props: PasswordInputProps) {
  const [visible, setVisible] = useState(false)

  return <span className="password-input">
    <input {...props} type={visible ? 'text' : 'password'} />
    <button
      type="button"
      className="password-visibility-toggle"
      aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
      aria-pressed={visible}
      onClick={() => setVisible(current => !current)}
    >
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {visible
          ? <><path d="M3 3l18 18" /><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" /><path d="M9.9 5.2A10.7 10.7 0 0 1 12 5c5.5 0 9 7 9 7a15.7 15.7 0 0 1-3.1 3.8" /><path d="M6.2 6.2C3.9 7.8 3 12 3 12s3.5 7 9 7a9.9 9.9 0 0 0 4-.8" /></>
          : <><path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="2.5" /></>}
      </svg>
    </button>
  </span>
}

function MapViewport({ center, zoom, origin, value, expanded, focusCenter = false }: {
  center: LatLngTuple
  zoom: number
  origin?: Coordinates | null
  value: Coordinates | null
  expanded: boolean
  focusCenter?: boolean
}) {
  const map = useMap()
  useEffect(() => {
    if (!focusCenter && origin && value) {
      map.fitBounds([
        [origin.latitude, origin.longitude],
        [value.latitude, value.longitude]
      ], { padding: [24, 24], maxZoom: 15 })
    } else {
      map.setView(center, zoom)
    }
  }, [center[0], center[1], focusCenter, map, origin?.latitude, origin?.longitude, value?.latitude, value?.longitude, zoom])
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => map.invalidateSize({ pan: false }))
    return () => window.cancelAnimationFrame(frame)
  }, [expanded, map])
  return null
}

function MapSelection({ onSelect }: { onSelect: (point: Coordinates) => void }) {
  useMapEvents({
    click(event) {
      onSelect({ latitude: event.latlng.lat, longitude: event.latlng.lng })
    }
  })
  return null
}

type AddressSearchResult = {
  id: string
  label: string
  latitude: number
  longitude: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function addressPart(properties: Record<string, unknown>, key: string): string | null {
  const value = properties[key]
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function parsePhotonResults(payload: unknown): AddressSearchResult[] {
  if (!isRecord(payload) || !Array.isArray(payload.features))
    throw new Error('invalid-response')

  return payload.features.flatMap((feature, index): AddressSearchResult[] => {
    if (!isRecord(feature) || !isRecord(feature.geometry) || !isRecord(feature.properties))
      return []
    const coordinates = feature.geometry.coordinates
    if (!Array.isArray(coordinates) || typeof coordinates[0] !== 'number' || typeof coordinates[1] !== 'number')
      return []
    const [longitude, latitude] = coordinates
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180)
      return []

    const properties = feature.properties
    const street = addressPart(properties, 'street')
    const houseNumber = addressPart(properties, 'housenumber')
    const streetLine = [street, houseNumber].filter((part): part is string => Boolean(part)).join(' ')
    const locality = addressPart(properties, 'city')
      || addressPart(properties, 'town')
      || addressPart(properties, 'village')
      || addressPart(properties, 'district')
    const parts = [
      addressPart(properties, 'name'),
      streetLine || null,
      addressPart(properties, 'postcode'),
      locality,
      addressPart(properties, 'state'),
      addressPart(properties, 'country')
    ].filter((part): part is string => Boolean(part))
    const uniqueParts = parts.filter((part, partIndex) =>
      parts.findIndex(candidate => candidate.toLocaleLowerCase() === part.toLocaleLowerCase()) === partIndex)
    if (uniqueParts.length === 0) return []

    const id = [properties.osm_type, properties.osm_id].filter(Boolean).join('-') || `${latitude}-${longitude}-${index}`
    return [{ id, label: uniqueParts.join(', '), latitude, longitude }]
  })
}

async function searchAddresses(query: string, signal: AbortSignal): Promise<AddressSearchResult[]> {
  const params = new URLSearchParams({ q: query, limit: '5' })
  const response = await fetch(`https://photon.komoot.io/api/?${params}`, {
    headers: { Accept: 'application/json' },
    signal
  })
  if (response.status === 429) throw new Error('rate-limit')
  if (!response.ok) throw new Error('service-unavailable')
  return parsePhotonResults(await response.json())
}

type LocationArea = { country: string; department: string; city: string }
type LocationOptionLevel = 'country' | 'department' | 'city'
type CountryCatalogEntry = { name: string }

let countryCatalogPromise: Promise<CountryCatalogEntry[]> | null = null
const departmentCatalogs = new Map<string, Promise<string[]>>()
const cityCatalogs = new Map<string, Promise<string[]>>()

function normalizeLocationOption(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().trim()
}

async function countriesNowData(path: string): Promise<unknown> {
  const response = await fetch(`https://countriesnow.space/api/v0.1/${path}`, {
    headers: { Accept: 'application/json' }
  })
  if (!response.ok) throw new Error('location-catalog-unavailable')
  const payload: unknown = await response.json()
  if (!isRecord(payload) || payload.error !== false || !('data' in payload))
    throw new Error('location-catalog-invalid')
  return payload.data
}

function loadCountryCatalog(): Promise<CountryCatalogEntry[]> {
  if (!countryCatalogPromise) {
    countryCatalogPromise = countriesNowData('countries')
      .then(data => {
        if (!Array.isArray(data)) throw new Error('location-catalog-invalid')
        return data.flatMap((entry): CountryCatalogEntry[] => {
          if (!isRecord(entry) || typeof entry.country !== 'string') return []
          return [{ name: entry.country }]
        })
      })
      .catch(error => {
        countryCatalogPromise = null
        throw error
      })
  }
  return countryCatalogPromise
}

function loadDepartmentCatalog(country: string): Promise<string[]> {
  const key = normalizeLocationOption(country)
  let catalog = departmentCatalogs.get(key)
  if (!catalog) {
    const params = new URLSearchParams({ country })
    catalog = countriesNowData(`countries/states/q?${params}`)
      .then(data => {
        if (!isRecord(data) || !Array.isArray(data.states))
          throw new Error('location-catalog-invalid')
        return data.states.flatMap((entry): string[] =>
          isRecord(entry) && typeof entry.name === 'string' ? [entry.name] : [])
      })
      .catch(error => {
        departmentCatalogs.delete(key)
        throw error
      })
    departmentCatalogs.set(key, catalog)
  }
  return catalog
}

function loadCityCatalog(country: string, department: string): Promise<string[]> {
  const key = `${normalizeLocationOption(country)}|${normalizeLocationOption(department)}`
  let catalog = cityCatalogs.get(key)
  if (!catalog) {
    const params = new URLSearchParams(department ? { country, state: department } : { country })
    const endpoint = department ? 'countries/state/cities/q' : 'countries/cities/q'
    catalog = countriesNowData(`${endpoint}?${params}`)
      .then(data => {
        if (!Array.isArray(data) || !data.every(city => typeof city === 'string'))
          throw new Error('location-catalog-invalid')
        return data
      })
      .catch(error => {
        cityCatalogs.delete(key)
        throw error
      })
    cityCatalogs.set(key, catalog)
  }
  return catalog
}

function displayDepartmentName(name: string) {
  return name.replace(/\s+Department$/i, '').trim()
}

function filterLocationOptions(options: string[], query: string) {
  const normalizedQuery = normalizeLocationOption(query)
  return options.filter((option, index) =>
    options.findIndex(candidate => normalizeLocationOption(candidate) === normalizeLocationOption(option)) === index
  ).filter(option => !normalizedQuery || normalizeLocationOption(option).includes(normalizedQuery))
}

async function searchLocationOptions(
  query: string,
  level: LocationOptionLevel,
  context: { country: string; department: string }
): Promise<string[]> {
  if (level === 'country') {
    const countries = await loadCountryCatalog()
    return filterLocationOptions(countries.map(country => country.name), query)
  }

  const country = context.country.trim()
  if (!country) return []
  if (level === 'department') {
    const departments = await loadDepartmentCatalog(country)
    return filterLocationOptions(departments.map(displayDepartmentName), query)
  }

  const department = context.department.trim()
  if (!department) {
    const cities = await loadCityCatalog(country, '')
    return filterLocationOptions(cities, query)
  }

  const departments = await loadDepartmentCatalog(country)
  const matchingDepartment = departments.find(name =>
    normalizeLocationOption(displayDepartmentName(name)) === normalizeLocationOption(department))
  if (!matchingDepartment) return []
  const cities = await loadCityCatalog(country, matchingDepartment)
  return filterLocationOptions(cities, query)
}

async function getCurrentDevicePosition() {
  if (Capacitor.isNativePlatform()) {
    let permission = await Geolocation.checkPermissions()
    if (permission.coarseLocation !== 'granted' && permission.location !== 'granted')
      permission = await Geolocation.requestPermissions({ permissions: ['coarseLocation'] })
    if (permission.coarseLocation !== 'granted' && permission.location !== 'granted')
      throw new Error('permission denied')
  }
  return Geolocation.getCurrentPosition({
    enableHighAccuracy: false,
    timeout: 20_000,
    maximumAge: 60_000
  })
}

async function reverseGeocodeArea(point: Coordinates): Promise<LocationArea | null> {
  const params = new URLSearchParams({
    lon: String(point.longitude),
    lat: String(point.latitude),
    limit: '5'
  })
  const response = await fetch(`https://photon.komoot.io/reverse?${params}`, {
    headers: { Accept: 'application/json' }
  })
  if (response.status === 429) throw new Error('rate-limit')
  if (!response.ok) throw new Error('service-unavailable')
  const payload: unknown = await response.json()
  if (!isRecord(payload) || !Array.isArray(payload.features))
    throw new Error('invalid-response')

  const areas = payload.features.flatMap((feature): LocationArea[] => {
    if (!isRecord(feature) || !isRecord(feature.properties)) return []
    const properties = feature.properties
    const type = addressPart(properties, 'type')?.toLowerCase() || ''
    const osmValue = addressPart(properties, 'osm_value')?.toLowerCase() || ''
    const city = addressPart(properties, 'city')
      || addressPart(properties, 'town')
      || addressPart(properties, 'village')
      || addressPart(properties, 'municipality')
      || (['city', 'town', 'village', 'municipality', 'locality']
        .some(value => type === value || osmValue === value)
        ? addressPart(properties, 'name')
        : null)
    const country = addressPart(properties, 'country')
    if (!city || !country) return []
    return [{
      city,
      department: addressPart(properties, 'state')
        || addressPart(properties, 'province')
        || addressPart(properties, 'region')
        || '',
      country
    }]
  })
  return areas[0] || null
}

function LocationAreaAutocomplete({ label, level, value, context, onChange, required = false, disabled = false }: {
  label: string
  level: LocationOptionLevel
  value: string
  context: { country: string; department: string }
  onChange: (value: string) => void
  required?: boolean
  disabled?: boolean
}) {
  const inputId = useId()
  const listId = `${inputId}-options`
  const [options, setOptions] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  const [focused, setFocused] = useState(false)

  useEffect(() => {
    const query = value.trim()
    if (disabled || !focused) {
      setOptions([])
      setLoading(false)
      setError('')
      return
    }

    const controller = new AbortController()
    setLoading(false)
    const debounce = window.setTimeout(() => {
      setLoading(true)
      setError('')
      void searchLocationOptions(query, level, context)
        .then(results => {
          if (!controller.signal.aborted) {
            setOptions(results)
            setOpen(true)
          }
        })
        .catch(() => {
          if (controller.signal.aborted) return
          setOptions([])
          setError('No se pudieron cargar las opciones. Puedes escribir el nombre manualmente.')
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false)
        })
    }, query.length < 2 ? 0 : 350)

    return () => {
      window.clearTimeout(debounce)
      controller.abort()
    }
  }, [context.country, context.department, disabled, focused, level, value])

  return <div className="location-area-autocomplete">
    <label htmlFor={inputId}>{label}</label>
    <input
      id={inputId}
      value={value}
      maxLength={120}
      required={required}
      disabled={disabled}
      autoComplete="off"
      role="combobox"
      aria-autocomplete="list"
      aria-haspopup="listbox"
      aria-expanded={open && options.length > 0}
      aria-controls={listId}
      aria-busy={loading}
      onFocus={() => {
        setFocused(true)
        setOpen(true)
      }}
      onBlur={event => {
        if (event.relatedTarget instanceof Node && event.currentTarget.parentElement?.contains(event.relatedTarget))
          return
        window.setTimeout(() => {
          setFocused(false)
          setOpen(false)
        }, 120)
      }}
      onChange={event => {
        setOptions([])
        setError('')
        setLoading(false)
        setFocused(true)
        onChange(event.target.value)
        setOpen(true)
      }}
    />
    {loading && <small aria-live="polite">Buscando sugerencias…</small>}
    {error && <small role="alert">{error}</small>}
    {open && options.length > 0 && <ul id={listId} className="location-area-options" role="listbox">
      {options.map(option => <li key={option}>
        <button type="button" role="option" onClick={() => {
          setFocused(false)
          onChange(option)
          setOptions([])
          setOpen(false)
        }}>{option}</button>
      </li>)}
    </ul>}
  </div>
}

function LocationAreaFields({ value, onChange, className = '' }: {
  value: LocationArea
  onChange: (value: LocationArea) => void
  className?: string
}) {
  return <div className={`location-area-fields ${className}`}>
    <LocationAreaAutocomplete
      label="País"
      level="country"
      value={value.country}
      context={{ country: '', department: '' }}
      required
      onChange={country => onChange({ country, department: '', city: '' })}
    />
    <LocationAreaAutocomplete
      label="Departamento/estado"
      level="department"
      value={value.department}
      context={{ country: value.country, department: '' }}
      disabled={!value.country.trim()}
      onChange={department => onChange({ ...value, department, city: '' })}
    />
    <LocationAreaAutocomplete
      label="Ciudad"
      level="city"
      value={value.city}
      context={{ country: value.country, department: value.department }}
      disabled={!value.country.trim()}
      required
      onChange={city => onChange({ ...value, city })}
    />
  </div>
}

function LocationMap({
  value, origin, onChange, valueKind = 'delivery',
  searchAreaCity, searchAreaDepartment, searchAreaCountry, requireSearchArea = false,
  detectionRequest = 0, onSearchAreaSave
}: {
  value: Coordinates | null
  origin?: Coordinates | null
  onChange?: (point: Coordinates) => void
  valueKind?: 'delivery' | 'restaurant'
  searchAreaCity?: string | null
  searchAreaDepartment?: string | null
  searchAreaCountry?: string | null
  requireSearchArea?: boolean
  detectionRequest?: number
  onSearchAreaSave?: (area: LocationArea) => Promise<void>
}) {
  const [searchAreaPoint, setSearchAreaPoint] = useState<Coordinates | null>(null)
  const [searchAreaZoom, setSearchAreaZoom] = useState<number | null>(null)
  const centerPoint = searchAreaPoint || value || origin
  const center: LatLngTuple = centerPoint ? [centerPoint.latitude, centerPoint.longitude] : DEFAULT_MAP_CENTER
  const zoom = searchAreaPoint ? searchAreaZoom ?? 12 : centerPoint ? 15 : 5
  const valueIcon = valueKind === 'restaurant' ? RESTAURANT_PIN : DELIVERY_PIN
  const valueLabel = valueKind === 'restaurant' ? 'Restaurante' : 'Entrega'
  const addressInputId = useId()
  const addressResultsId = `${addressInputId}-results`
  const [locating, setLocating] = useState(false)
  const [locationError, setLocationError] = useState('')
  const [locationAccuracy, setLocationAccuracy] = useState<number | null>(null)
  const [mapExpanded, setMapExpanded] = useState(false)
  const [addressQuery, setAddressQuery] = useState('')
  const [addressResults, setAddressResults] = useState<AddressSearchResult[]>([])
  const [searchingAddress, setSearchingAddress] = useState(false)
  const [addressError, setAddressError] = useState('')
  const [searchCity, setSearchCity] = useState(searchAreaCity || '')
  const [searchDepartment, setSearchDepartment] = useState(searchAreaDepartment || '')
  const [searchCountry, setSearchCountry] = useState(searchAreaCountry || '')
  const [detectingSearchArea, setDetectingSearchArea] = useState(false)
  const [searchAreaConfirmed, setSearchAreaConfirmed] = useState(
    !requireSearchArea || Boolean(searchAreaCity?.trim() && searchAreaCountry?.trim())
  )
  const [searchAreaEditorOpen, setSearchAreaEditorOpen] = useState(
    requireSearchArea && !(searchAreaCity?.trim() && searchAreaCountry?.trim())
  )
  const [savingSearchArea, setSavingSearchArea] = useState(false)
  const searchAreaManuallyEdited = useRef(false)
  const deliveryLocationManuallySelected = useRef(false)
  const searchAreaReady = !requireSearchArea ||
    (searchAreaConfirmed && Boolean(searchCity.trim() && searchCountry.trim()))
  const handlePointChange = useCallback((point: Coordinates) => {
    setLocationAccuracy(null)
    setSearchAreaPoint(null)
    setSearchAreaZoom(null)
    deliveryLocationManuallySelected.current = true
    onChange?.(point)
  }, [onChange])

  useEffect(() => {
    if (!mapExpanded) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMapExpanded(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [mapExpanded])

  useEffect(() => {
    if (searchAreaCity?.trim() && searchAreaCountry?.trim()) {
      setSearchCity(searchAreaCity)
      setSearchDepartment(searchAreaDepartment || '')
      setSearchCountry(searchAreaCountry)
      setSearchAreaConfirmed(true)
      setSearchAreaEditorOpen(false)
    } else if (requireSearchArea) {
      setSearchAreaConfirmed(false)
      setSearchAreaEditorOpen(true)
    }
  }, [searchAreaCity, searchAreaDepartment, searchAreaCountry, requireSearchArea])

  useEffect(() => {
    if (!requireSearchArea) return
    let cancelled = false
    searchAreaManuallyEdited.current = false
    deliveryLocationManuallySelected.current = false
    setDetectingSearchArea(true)

    void (async () => {
      let devicePoint: Coordinates | null = null
      let deviceAccuracy: number | null = null
      try {
        const position = await getCurrentDevicePosition()
        if (cancelled) return
        devicePoint = { latitude: position.coords.latitude, longitude: position.coords.longitude }
        deviceAccuracy = position.coords.accuracy
        if (!deliveryLocationManuallySelected.current) {
          onChange?.(devicePoint)
          setLocationAccuracy(deviceAccuracy)
          setSearchAreaPoint(devicePoint)
          setSearchAreaZoom(15)
        }
      } catch {
        devicePoint = null
      }
      if (cancelled) return

      const candidates = [
        ...(devicePoint ? [{ point: devicePoint, source: 'device' as const }] : []),
        ...(!devicePoint && !searchAreaCity?.trim() && !searchAreaCountry?.trim() && origin
          ? [{ point: origin, source: 'restaurant' as const }]
          : [])
      ]
      let geocodingFailed = false
      for (const candidate of candidates) {
        try {
          const area = await reverseGeocodeArea(candidate.point)
          if (cancelled) return
          if (searchAreaManuallyEdited.current || deliveryLocationManuallySelected.current) return
          if (!area) continue
          setSearchCity(area.city)
          setSearchDepartment(area.department)
          setSearchCountry(area.country)
          if (candidate.source === 'restaurant') {
            setSearchAreaPoint(candidate.point)
            setSearchAreaZoom(12)
          }
          setSearchAreaConfirmed(true)
          setAddressError(candidate.source === 'restaurant'
            ? 'No detectamos tu ubicación; usamos la zona del restaurante. Puedes cambiarla.'
            : '')
          setLocationError('')
          return
        } catch {
          geocodingFailed = true
        }
      }
      if (!cancelled && !searchAreaManuallyEdited.current && !deliveryLocationManuallySelected.current) {
        setLocationError(searchAreaCity?.trim() && searchAreaCountry?.trim()
          ? geocodingFailed
            ? 'Detectamos el punto, pero no pudimos actualizar la zona; se conserva la de tu perfil.'
            : 'No pudimos actualizar la zona; se conserva la de tu perfil.'
          : geocodingFailed
            ? 'No pudimos determinar la ciudad automáticamente. Indícala o habilita la ubicación.'
            : 'No pudimos detectar tu ciudad. Indícala en los campos para buscar direcciones.')
      }
    })()
      .catch(() => {
        if (!cancelled && !searchAreaManuallyEdited.current)
          setLocationError('No pudimos detectar tu ubicación. Indica tu ciudad y país para continuar.')
      })
      .finally(() => {
        if (!cancelled) setDetectingSearchArea(false)
      })
    return () => { cancelled = true }
  }, [detectionRequest, onChange, origin?.latitude, origin?.longitude, requireSearchArea])

  useEffect(() => {
    const query = addressQuery.trim()
    setSearchingAddress(false)
    if (query.length < 3 || !searchAreaReady) {
      setAddressResults([])
      return
    }

    const controller = new AbortController()
    const debounce = window.setTimeout(() => {
      setSearchingAddress(true)
      const fullQuery = requireSearchArea
        ? [query, searchCity.trim(), searchDepartment.trim(), searchCountry.trim()].filter(Boolean).join(', ')
        : query
      void searchAddresses(fullQuery, controller.signal)
        .then(results => {
          if (controller.signal.aborted) return
          setAddressResults(results)
          if (results.length === 0) {
            setAddressError(requireSearchArea
              ? `No encontramos esa dirección en ${[searchCity, searchDepartment, searchCountry].filter(Boolean).join(', ')}. Revisa la ciudad o el país.`
              : 'No encontramos esa dirección. Prueba agregando la ciudad.')
            if (requireSearchArea) {
              setSearchAreaConfirmed(false)
              setSearchAreaEditorOpen(true)
            }
          }
        })
        .catch(reason => {
          if (controller.signal.aborted) return
          const message = reason instanceof Error ? reason.message : ''
          setAddressError(message === 'rate-limit'
            ? 'El buscador está ocupado. Espera un momento e inténtalo de nuevo.'
            : 'No se pudieron cargar sugerencias. Revisa tu conexión e inténtalo de nuevo.')
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearchingAddress(false)
        })
    }, 500)
    return () => {
      window.clearTimeout(debounce)
      controller.abort()
    }
  }, [addressQuery, requireSearchArea, searchAreaReady, searchCity, searchDepartment, searchCountry])

  function selectAddress(result: AddressSearchResult) {
    handlePointChange({ latitude: result.latitude, longitude: result.longitude })
    setAddressQuery('')
    setAddressResults([])
    setAddressError('')
    setLocationError('')
  }

  async function saveSearchArea() {
    const city = searchCity.trim()
    const department = searchDepartment.trim()
    const country = searchCountry.trim()
    if (!city || city.length > 120 || department.length > 120 || !country || country.length > 120) {
      setAddressError('La ciudad y el país son obligatorios; cada dato puede tener hasta 120 caracteres.')
      return
    }

    setSavingSearchArea(true)
    setAddressError('')
    try {
      await onSearchAreaSave?.({ city, department, country })
      let areaPoint: Coordinates | null = null
      let areaLookupMessage = ''
      try {
        const [result] = await searchAddresses(
          [city, department, country].filter(Boolean).join(', '),
          new AbortController().signal
        )
        if (result)
          areaPoint = { latitude: result.latitude, longitude: result.longitude }
        else
          areaLookupMessage = 'Guardamos la zona, pero no encontramos su centro. Busca una dirección o marca el punto en el mapa.'
      } catch (reason) {
        areaLookupMessage = reason instanceof Error && reason.message === 'rate-limit'
          ? 'Guardamos la zona, pero el buscador está ocupado. Busca una dirección o marca el punto en el mapa.'
          : 'Guardamos la zona, pero no pudimos ubicar su centro. Busca una dirección o marca el punto en el mapa.'
      }
      setSearchAreaPoint(areaPoint)
      setSearchAreaZoom(areaPoint ? 12 : null)
      setSearchCity(city)
      setSearchDepartment(department)
      setSearchCountry(country)
      setSearchAreaConfirmed(true)
      setSearchAreaEditorOpen(false)
      setAddressQuery('')
      setAddressError(areaLookupMessage)
    } catch (reason) {
      setAddressError(reason instanceof Error ? reason.message : 'No se pudo guardar la ciudad y el país.')
    } finally {
      setSavingSearchArea(false)
    }
  }

  async function useCurrentLocation() {
    setLocating(true)
    setLocationError('')
    try {
      const position = await getCurrentDevicePosition()
      handlePointChange({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude
      })
      setLocationAccuracy(position.coords.accuracy)
    } catch (reason) {
      const code = typeof reason === 'object' && reason !== null && 'code' in reason
        ? String(reason.code)
        : ''
      const message = reason instanceof Error ? reason.message.toLowerCase() : ''
      setLocationError(code === 'OS-PLUG-GLOC-0003' || message.includes('permission') || message.includes('denied')
        ? 'No se concedió el permiso de ubicación. Puedes activarlo en los ajustes del dispositivo.'
        : code === 'OS-PLUG-GLOC-0007' || code === 'OS-PLUG-GLOC-0009' || message.includes('not enabled')
          ? 'Activa la ubicación del dispositivo e inténtalo de nuevo.'
          : code === 'OS-PLUG-GLOC-0010' || message.includes('timeout')
            ? 'No se detectó la ubicación a tiempo. Inténtalo otra vez en un lugar con mejor señal.'
            : 'No se pudo detectar la ubicación. Revisa los permisos y la configuración del dispositivo.')
    } finally {
      setLocating(false)
    }
  }

  const mapContent = <div
    className={`location-map${mapExpanded ? ' location-map-fullscreen' : ''}`}
    role={mapExpanded ? 'dialog' : undefined}
    aria-modal={mapExpanded || undefined}
    aria-label={mapExpanded ? 'Mapa a pantalla completa' : undefined}
  >
    <div className="location-map-toolbar">
      {onChange && <div className="location-map-controls">
        {requireSearchArea && (searchAreaEditorOpen
          ? <div className="location-map-area-editor">
              <strong>¿En qué país, departamento y ciudad buscas?</strong>
              {detectingSearchArea && <small aria-live="polite">Detectando tu ubicación para completar la zona…</small>}
              <LocationAreaFields
                className="location-map-area-fields"
                value={{ country: searchCountry, department: searchDepartment, city: searchCity }}
                onChange={area => {
                  searchAreaManuallyEdited.current = true
                  setSearchCity(area.city)
                  setSearchDepartment(area.department)
                  setSearchCountry(area.country)
                  setSearchAreaConfirmed(false)
                  setAddressError('')
                }}
              />
              <button
                className="button secondary"
                type="button"
                disabled={savingSearchArea || !searchCity.trim() || !searchCountry.trim()}
                onClick={() => void saveSearchArea()}
              >{savingSearchArea ? 'Guardando…' : 'Usar esta ubicación'}</button>
            </div>
          : <div className="location-map-area-summary">
              <span>{detectingSearchArea
                ? 'Detectando tu ubicación actual…'
                : `Buscando en ${[searchCity, searchDepartment, searchCountry].filter(Boolean).join(', ')}`}</span>
              <button type="button" className="text-button" onClick={() => {
                setSearchAreaEditorOpen(true)
                setSearchAreaConfirmed(false)
                setAddressQuery('')
                setAddressError('')
              }}>Cambiar</button>
            </div>)}
        <div className="location-map-search">
          <label htmlFor={addressInputId}>Buscar una dirección</label>
          <input
            id={addressInputId}
            type="search"
            autoComplete="street-address"
            placeholder={searchAreaReady ? 'Escribe una calle o lugar' : 'Primero indica ciudad y país'}
            value={addressQuery}
            disabled={!searchAreaReady}
            aria-autocomplete="list"
            aria-expanded={addressResults.length > 0}
            aria-controls={addressResultsId}
            aria-busy={searchingAddress}
            onChange={event => {
              setAddressQuery(event.target.value)
              setAddressResults([])
              setAddressError('')
            }}
          />
          <small>{searchAreaReady
            ? `Al escribir, Photon busca en ${requireSearchArea ? [searchCity, searchDepartment, searchCountry].filter(Boolean).join(', ') : 'OpenStreetMap'}.`
            : 'Indica una ciudad y un país para ver sugerencias cercanas.'}</small>
          {searchingAddress && <span className="location-map-search-status" aria-live="polite">Buscando sugerencias…</span>}
          {addressResults.length > 0 && <ul id={addressResultsId} className="location-map-search-results" role="listbox">
            {addressResults.map(result => <li key={result.id}>
              <button type="button" role="option" onClick={() => selectAddress(result)}>{result.label}</button>
            </li>)}
          </ul>}
          {addressError && <p className="location-map-error" role="alert">{addressError}</p>}
        </div>
        <button className="button secondary" type="button" disabled={locating || !searchAreaReady} onClick={() => void useCurrentLocation()}>
          {locating ? 'Buscando ubicación…' : 'Usar mi ubicación actual'}
        </button>
        {locationError && <p className="location-map-error" role="alert">{locationError}</p>}
      </div>}
      <button
        className="button secondary location-map-expand"
        type="button"
        aria-label={mapExpanded ? 'Cerrar mapa a pantalla completa' : 'Ampliar mapa a pantalla completa'}
        aria-expanded={mapExpanded}
        onClick={() => setMapExpanded(current => !current)}
      >{mapExpanded ? 'Cerrar mapa' : 'Ampliar mapa'}</button>
    </div>
    <MapContainer center={center} zoom={zoom} scrollWheelZoom className="location-map-canvas">
      <MapViewport
        center={center}
        zoom={zoom}
        origin={origin}
        value={value}
        expanded={mapExpanded}
        focusCenter={searchAreaPoint != null}
      />
      <TileLayer
        attribution="&copy; OpenStreetMap contributors"
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      {origin && <Marker position={[origin.latitude, origin.longitude]} icon={RESTAURANT_PIN}><Tooltip>Restaurante</Tooltip></Marker>}
      {value && <Marker
        position={[value.latitude, value.longitude]}
        icon={valueIcon}
        draggable={Boolean(onChange && searchAreaReady)}
        eventHandlers={onChange && searchAreaReady ? {
          dragend(event) {
            const point = event.target.getLatLng()
            handlePointChange({ latitude: point.lat, longitude: point.lng })
          }
        } : undefined}
      ><Tooltip>{valueLabel}</Tooltip></Marker>}
      {onChange && searchAreaReady && <MapSelection onSelect={handlePointChange} />}
    </MapContainer>
    <p>{onChange
      ? !searchAreaReady
        ? 'Primero indica y confirma tu país y ciudad para seleccionar una ubicación.'
        : value ? 'Toca el mapa o arrastra el marcador para ajustar la ubicación.' : 'Toca el mapa para marcar la ubicación.'
      : 'Mapa de ubicación del restaurante y destino de entrega.'}</p>
    {value && <small>
      Coordenadas: {value.latitude.toFixed(5)}, {value.longitude.toFixed(5)}
      {locationAccuracy != null ? ` · Precisión aproximada: ±${Math.round(locationAccuracy)} m` : ''}
    </small>}
  </div>

  return mapExpanded ? createPortal(mapContent, document.body) : mapContent
}

function OrderTracking({ order }: { order: Order }) {
  const cancelled = order.status === 'Cancelled'
  const completed = order.status === 'Completed'
  const activeIndex = cancelled ? -1 : ({ Pending: 0, Preparing: 1, Ready: 2, Served: 3, Completed: 3, Cancelled: -1 } as const)[order.status]
  const steps = [
    { label: 'Confirmado', icon: '1' },
    { label: 'Preparando', icon: '2' },
    { label: 'Listo', icon: '3' },
    { label: order.type === 'Delivery' ? 'En camino' : 'Entregado', icon: '4' }
  ]

  return <div className={`order-tracking ${cancelled ? 'cancelled' : ''}`}>
    {cancelled ? <p className="order-tracking-cancelled">Este pedido fue cancelado.</p> : <>
      <div className="order-tracking-steps" aria-label={`Estado del pedido: ${statusLabels[order.status]}`}>
        {steps.map((step, index) => <div
          key={step.label}
          className={`order-tracking-step ${index < activeIndex ? 'done' : index === activeIndex ? 'active' : ''}`}
        >
          <span>{index < activeIndex ? '✓' : step.icon}</span>
          <small>{step.label}</small>
        </div>)}
      </div>
      {completed && order.type === 'Delivery' && <p className="order-tracking-complete">Pedido entregado.</p>}
    </>}
    {order.type === 'Delivery' && order.fulfillmentDetails && <div className="order-delivery-map">
      <div className="order-delivery-map-address"><span aria-hidden="true">📍</span><div><small>Dirección de entrega</small><strong>{order.fulfillmentDetails}</strong></div></div>
      {order.deliveryLatitude != null && order.deliveryLongitude != null
        ? <LocationMap
            value={{ latitude: order.deliveryLatitude, longitude: order.deliveryLongitude }}
            origin={order.restaurantLatitude != null && order.restaurantLongitude != null
              ? { latitude: order.restaurantLatitude, longitude: order.restaurantLongitude }
              : null}
          />
        : <p className="order-map-unavailable">Este pedido no tiene un punto de entrega guardado en el mapa.</p>}
    </div>}
  </div>
}

const PERMISSION_GROUPS: { title: string; items: { key: string; label: string; hint?: string }[] }[] = [
  { title: 'Ventas', items: [
    { key: 'pos', label: 'Tomar pedidos y cobrar', hint: 'Crear pedidos en el punto de venta y registrar el pago.' }
  ] },
  { title: 'Mesas y reservas', items: [
    { key: 'tables.occupy', label: 'Marcar mesas como ocupadas o disponibles' },
    { key: 'reservations.table', label: 'Reservar mesas y ver su historial', hint: 'Desde el detalle de cada mesa; incluye cancelar reservas.' },
    { key: 'reservations.manage', label: 'Gestionar las reservas de los clientes', hint: 'Sección Reservas: confirmar, rechazar y cancelar. Incluye reservar mesas.' },
    { key: 'floorplan.edit', label: 'Editar el plano de mesas' }
  ] },
  { title: 'Cocina', items: [
    { key: 'kitchen.view', label: 'Ver la pantalla de cocina' },
    { key: 'kitchen.update', label: 'Cambiar el estado de los pedidos', hint: 'Incluye ver la pantalla de cocina.' }
  ] },
  { title: 'Gestión', items: [
    { key: 'reports.view', label: 'Ver los informes diarios' },
    { key: 'customers.view', label: 'Ver los clientes y su historial' },
    { key: 'menu.edit', label: 'Editar el menú' }
  ] }
]
const ALL_PERMISSIONS = PERMISSION_GROUPS.flatMap(group => group.items.map(item => item.key))
const DEFAULT_PERMISSIONS: Record<string, string[]> = {
  Administrator: ALL_PERMISSIONS,
  Manager: ['reservations.table', 'reservations.manage', 'kitchen.view', 'reports.view', 'customers.view'],
  Cashier: ['pos', 'tables.occupy', 'reservations.table'],
  Kitchen: ['kitchen.view', 'kitchen.update'],
  Staff: []
}
// Cada permiso que exige otro lo arrastra (el servidor aplica las mismas reglas).
const PERMISSION_REQUIRES: Record<string, string> = { 'kitchen.update': 'kitchen.view', 'reservations.manage': 'reservations.table' }
function userCan(user: User | null, permission: string) {
  if (!user) return false
  return (user.permissions ?? DEFAULT_PERMISSIONS[user.role] ?? []).includes(permission)
}
function homePageFor(user: User): 'pos' | 'tables' | 'kitchen' | 'reports' {
  if (userCan(user, 'pos')) return 'pos'
  if (userCan(user, 'kitchen.view')) return 'kitchen'
  if (userCan(user, 'reports.view')) return 'reports'
  return 'tables'
}
const roleLabels: Record<Role, string> = {
  Staff: 'Personalizado',
  Administrator: 'Administrador',
  Cashier: 'Cajero/a',
  Kitchen: 'Cocina',
  Manager: 'Gerente'
}
const orderTypeLabels: Record<OrderType, string> = {
  DineIn: 'En mesa',
  Takeaway: 'Para llevar',
  Delivery: 'Domicilio',
  QuickSale: 'Venta rápida'
}
const statusLabels: Record<Status, string> = {
  Pending: 'Pendiente',
  Preparing: 'En preparación',
  Ready: 'Listo',
  Served: 'Entregado',
  Completed: 'Completado',
  Cancelled: 'Cancelado'
}
const activityLabels: Record<string, string> = {
  'restaurant registered': 'Restaurante registrado',
  'user created': 'Usuario creado',
  'user password changed': 'Contraseña de usuario cambiada',
  'menu category created': 'Categoría del menú creada',
  'menu item created': 'Producto del menú creado',
  'menu item updated': 'Producto del menú actualizado',
  'table created': 'Mesa creada',
  'table restored to floor plan': 'Mesa restaurada al plano',
  'order created': 'Pedido creado',
  'order status pending': 'Pedido marcado como pendiente',
  'order status preparing': 'Pedido en preparación',
  'order status ready': 'Pedido marcado como listo',
  'order status served': 'Pedido entregado',
  'order status completed': 'Pedido completado',
  'order checked out': 'Pedido cobrado',
  'role created': 'Rol creado',
  'role updated': 'Permisos de un rol actualizados',
  'role deleted': 'Rol eliminado',
  'user role changed': 'Rol de un usuario cambiado',
  'user deactivated': 'Cuenta desactivada',
  'user activated': 'Cuenta reactivada',
  'user password reset': 'Contraseña de un usuario restablecida'
}
const errorTranslations: Record<string, string> = {
  'Invalid username or password.': 'El usuario o la contraseña no son correctos.',
  'Enter a role name of 1–60 characters (not a built-in role name) and valid permissions.': 'Escribe un nombre de rol de 1 a 60 caracteres (que no sea el de un rol integrado) y permisos válidos.',
  'Enter valid permissions.': 'Elige permisos válidos.',
  'The Administrator role cannot be edited.': 'El rol de Administrador no se puede editar.',
  'Built-in roles cannot be deleted.': 'Los roles integrados no se pueden eliminar.',
  'This role still has members. Reassign them before deleting it.': 'Este rol todavía tiene integrantes. Cámbiales el rol antes de eliminarlo.',
  'A role with that name already exists.': 'Ya existe un rol con ese nombre.',
  'The selected role does not exist.': 'El rol elegido no existe.',
  'You cannot change your own role.': 'No puedes cambiar tu propio rol.',
  'You cannot deactivate your own account.': 'No puedes desactivar tu propia cuenta.',
  'Use the Account page to change your own password.': 'Para cambiar tu propia contraseña usa la sección Cuenta.',
  'That username is already registered. Choose another one.': 'Ese nombre de usuario ya está registrado. Elige otro.',
  'A user with that username already exists.': 'Ya existe un usuario con ese nombre.',
  'Username and password are required.': 'Se requieren el nombre de usuario y la contraseña.',
  'The current password is incorrect.': 'La contraseña actual no es correcta.',
  'Enter the current password and a new password of 12–256 characters.': 'Escribe la contraseña actual y una nueva de entre 12 y 256 caracteres.',
  'Enter a restaurant name of 1–120 characters.': 'Escribe un nombre de restaurante de entre 1 y 120 caracteres.',
  'Username must be 3–80 characters and use only letters, numbers, dots, dashes, or underscores.': 'El nombre de usuario debe tener entre 3 y 80 caracteres y solo puede incluir letras, números, puntos, guiones y guiones bajos.',
  'Password must be 12–256 characters.': 'La contraseña debe tener entre 12 y 256 caracteres.',
  'Provide a username (1–80 characters), password (12–256 characters), and a valid role.': 'Indica un nombre de usuario (1–80 caracteres), una contraseña (12–256 caracteres) y un rol válido.',
  'Category name is required.': 'El nombre de la categoría es obligatorio.',
  'A category with that name already exists.': 'Ya existe una categoría con ese nombre.',
  'A name and a price between 0 and 1,000,000 are required.': 'El nombre y un precio entre 0 y 1.000.000 son obligatorios.',
  'The selected category does not exist.': 'La categoría seleccionada no existe.',
  'A table name and positive seat count are required.': 'El nombre de la mesa y un número positivo de puestos son obligatorios.',
  'A table with that name already exists.': 'Ya existe una mesa con ese nombre.',
  'Select a valid order type and between 1 and 100 order lines.': 'Selecciona un tipo de pedido válido y agrega entre 1 y 100 productos.',
  'Dine-in orders require a table; other order types must not include one.': 'Los pedidos en mesa requieren seleccionar una mesa; los demás tipos no deben incluirla.',
  'Discount must be non-negative and a percentage cannot exceed 100.': 'El descuento no puede ser negativo ni superar el 100 %.',
  'Order lines cannot be null.': 'Los productos del pedido no pueden estar vacíos.',
  'Each item must have a valid quantity and notes of at most 300 characters.': 'Cada producto debe tener una cantidad válida y notas de hasta 300 caracteres.',
  'The selected table is unavailable.': 'La mesa seleccionada no está disponible.',
  'The selected table already has an active order.': 'La mesa seleccionada ya tiene un pedido activo.',
  'One or more selected menu items are unavailable.': 'Uno o más productos seleccionados no están disponibles.',
  'Order subtotal exceeds the supported maximum.': 'El subtotal del pedido supera el máximo permitido.',
  'Unknown order status.': 'El estado del pedido no es válido.',
  'Select Pending, Preparing, Ready, or Served.': 'Selecciona pendiente, en preparación, listo o entregado.',
  'Payment method must be Cash or Card.': 'El método de pago debe ser efectivo o tarjeta.',
  'This order is already closed.': 'Este pedido ya está cerrado.',
  'One or more validation errors occurred.': 'Hay uno o más errores de validación. Revisa los datos e inténtalo de nuevo.',
  'Request failed': 'La solicitud no se pudo completar.',
  'Failed to fetch': 'No se pudo conectar con el servidor. Comprueba que el backend esté iniciado.',
  'NetworkError when attempting to fetch resource.': 'No se pudo conectar con el servidor. Comprueba que el backend esté iniciado.'
}
function roleDisplayName(user: User) {
  return user.role === 'Staff' ? user.roleName || roleLabels.Staff : roleLabels[user.role]
}
function translateError(message: string) {
  const translated = errorTranslations[message]
  if (translated) return translated
  if (/^Request failed \(\d+\)$/.test(message)) return `La solicitud no se pudo completar (${message.match(/\d+/)?.[0]}).`
  return message
}

function chairPositions(kind: FloorShape['kind'], seats: number, width: number, height: number) {
  const count = Math.min(seats, 24)
  if (count <= 0) return []
  if (kind === 'circle') {
    return Array.from({ length: count }, (_, index) => {
      const angle = index * 2 * Math.PI / count - Math.PI / 2
      return {
        left: `${50 + Math.cos(angle) * (50 + 14 / Math.max(width, 1) * 100)}%`,
        top: `${50 + Math.sin(angle) * (50 + 14 / Math.max(height, 1) * 100)}%`,
        transform: 'translate(-50%, -50%)'
      }
    })
  }
  const points = kind === 'triangle'
    ? [[.5, .08], [.92, .92], [.08, .92]]
    : [[.15, .2], [.85, .2], [.85, .8], [.15, .8]]
  const edges = points.map((point, index) => {
    const next = points[(index + 1) % points.length]
    return { x: (next[0] - point[0]) * width, y: (next[1] - point[1]) * height, startX: point[0] * width, startY: point[1] * height }
  })
  const lengths = edges.map(edge => Math.hypot(edge.x, edge.y))
  const perimeter = lengths.reduce((sum, length) => sum + length, 0)
  return Array.from({ length: count }, (_, index) => {
    let remaining = (index + .5) * perimeter / count
    let edgeIndex = 0
    while (edgeIndex < lengths.length - 1 && remaining > lengths[edgeIndex]) {
      remaining -= lengths[edgeIndex]
      edgeIndex++
    }
    const edge = edges[edgeIndex]
    const ratio = remaining / lengths[edgeIndex]
    const length = lengths[edgeIndex]
    const normalX = edge.y / length
    const normalY = -edge.x / length
    const x = edge.startX + edge.x * ratio + normalX * 14
    const y = edge.startY + edge.y * ratio + normalY * 14
    return {
      left: `${x / Math.max(width, 1) * 100}%`,
      top: `${y / Math.max(height, 1) * 100}%`,
      transform: 'translate(-50%, -50%)'
    }
  })
}

function canFitChairs(kind: FloorShape['kind'], seats: number, width: number, height: number) {
  const perimeter = kind === 'circle'
    ? Math.PI * Math.min(width, height)
    : kind === 'triangle'
      ? Math.hypot(width * .42, height * .84) * 2 + width * .84
      : 2 * (width + height) * .7
  return perimeter >= Math.min(seats, 24) * 18
}

// Una mesa o figura cuyo salón ya no está en el plano (p. ej. el salón por defecto se creó dos veces y
// ganó el otro) se trata como "sin salón", y el resto del código la coloca en el primer salón en vez de
// esconderla. Devuelve el mismo array si no hay nada que corregir, para no disparar efectos de más.
function withExistingRooms<T extends { roomId: string | null }>(items: T[], objects: FloorShape[]): T[] {
  const roomIds = new Set(objects.filter(item => item.kind === 'room').map(item => item.id))
  if (roomIds.size === 0 || !items.some(item => item.roomId && !roomIds.has(item.roomId))) return items
  return items.map(item => item.roomId && !roomIds.has(item.roomId) ? { ...item, roomId: null } : item)
}

function boundsOverlap(a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }, spacing = 32) {
  return a.x < b.x + b.width + spacing &&
    a.x + a.width + spacing > b.x &&
    a.y < b.y + b.height + spacing &&
    a.y + a.height + spacing > b.y
}

let emailEnabledCache: boolean | null = null
function useEmailEnabled() {
  const [enabled, setEnabled] = useState(emailEnabledCache ?? false)
  useEffect(() => {
    if (emailEnabledCache !== null) return
    fetch(`${API_URL}/api/public/config`)
      .then(response => response.ok ? response.json() as Promise<{ emailEnabled?: boolean }> : null)
      .then(config => { emailEnabledCache = !!config?.emailEnabled; setEnabled(emailEnabledCache) })
      .catch(() => undefined)
  }, [])
  return enabled
}

async function api<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_URL}/api${path}`, {
    ...init,
    headers: {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      Authorization: `Bearer ${token}`,
      ...init.headers
    }
  })
  if (!response.ok) {
    if (response.status === 401) {
      window.dispatchEvent(new Event('mesa-session-expired'))
      throw new Error('Tu sesión venció o ya no es válida. Inicia sesión de nuevo; los cambios pendientes del plano se conservaron.')
    }
    let message = `La solicitud no se pudo completar (${response.status}).`
    try {
      const payload = await response.json() as { title?: string; error?: string; detail?: string; errors?: Record<string, string[]> }
      message = translateError(payload.detail || payload.title || payload.error || Object.values(payload.errors || {}).flat().join(' ') || message)
    } catch {
      // Keep the HTTP status message when the server returns no JSON body.
    }
    throw new Error(message)
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

function App() {
  const [user, setUser] = useState<User | null>(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem('mesa-session') || 'null') as User | null
      if (!saved?.restaurantId) {
        sessionStorage.removeItem('mesa-session')
        return null
      }
      return saved
    } catch { return null }
  })
  const [pendingPayment, setPendingPayment] = useState<PendingPayment | null>(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem('mesa-pending-payment') || 'null') as PendingPayment | null
      return saved?.restaurantId ? saved : null
    } catch { return null }
  })
  const [loginName, setLoginName] = useState('')
  const [loginPassword, setLoginPassword] = useState('')
  const [restaurantName, setRestaurantName] = useState('')
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login')
  const [loginError, setLoginError] = useState('')
  const [page, setPage] = useState<'pos' | 'tables' | 'menu' | 'kitchen' | 'reports' | 'setup' | 'customers' | 'account'>(() =>
    user ? homePageFor(user) : 'pos'
  )
  const [categories, setCategories] = useState<Category[]>([])
  const [tables, setTables] = useState<DiningTable[]>([])
  const [reservationsTick, setReservationsTick] = useState(0)
  useEffect(() => {
    // En la barra inferior del celular, mantiene a la vista la opción activa del menú.
    document.querySelector('.sidebar nav .nav-link.active')?.scrollIntoView({ inline: 'center', block: 'nearest' })
  }, [page])
  const [orders, setOrders] = useState<Order[]>([])
  const [report, setReport] = useState<Report | null>(null)
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null)
  const [orderType, setOrderType] = useState<OrderType>('QuickSale')
  const [tableId, setTableId] = useState('')
  const [cart, setCart] = useState<CartLine[]>([])
  const [discountType, setDiscountType] = useState<'Fixed' | 'Percent'>('Fixed')
  const [discountValue, setDiscountValue] = useState(0)
  const [paymentMethod, setPaymentMethod] = useState<'Cash' | 'Card'>('Cash')
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    function handleSessionExpired() {
      sessionStorage.removeItem('mesa-session')
      setUser(null)
      setLoginError('Tu sesión venció o ya no es válida. Inicia sesión de nuevo; los cambios pendientes del plano se conservaron.')
    }
    window.addEventListener('mesa-session-expired', handleSessionExpired)
    return () => window.removeEventListener('mesa-session-expired', handleSessionExpired)
  }, [])

  const canPos = userCan(user, 'pos')
  const canKitchen = userCan(user, 'kitchen.view')
  const canUpdateKitchen = userCan(user, 'kitchen.update')
  const canReports = userCan(user, 'reports.view')
  const canCustomers = userCan(user, 'customers.view')
  const canMenu = userCan(user, 'menu.edit')
  const isAdmin = user?.role === 'Administrator'

  // Los permisos del rol pueden cambiar mientras la sesión sigue abierta: se consultan al entrar y cada 30 s.
  useEffect(() => {
    if (!user) return
    let cancelled = false
    const refreshAccess = () => api<{ role: Role; roleName: string; permissions: string[] }>('/auth/me', user.token).then(me => {
      if (cancelled) return
      if (me.role === user.role && me.roleName === user.roleName && JSON.stringify(me.permissions) === JSON.stringify(user.permissions)) return
      const next = { ...user, ...me }
      setUser(next)
      sessionStorage.setItem('mesa-session', JSON.stringify(next))
    }).catch(() => undefined)
    void refreshAccess()
    const timer = window.setInterval(refreshAccess, 30_000)
    return () => { cancelled = true; window.clearInterval(timer) }
  }, [user])

  useEffect(() => {
    if (!user) return
    const allowed = { pos: canPos, tables: true, menu: canMenu, kitchen: canKitchen, reports: canReports, customers: canCustomers, setup: isAdmin, account: true }
    if (!allowed[page]) setPage(homePageFor(user))
  }, [user, page, canPos, canMenu, canKitchen, canReports, canCustomers, isAdmin])
  const activePendingPayment = pendingPayment?.restaurantId === user?.restaurantId ? pendingPayment : null

  const loadMenuAndTables = useCallback(async (token: string) => {
    const [menu, currentTables] = await Promise.all([
      api<Category[]>('/menu', token),
      api<DiningTable[]>('/tables', token)
    ])
    setCategories(menu)
    setTables(currentTables)
    setSelectedCategory(current => current && menu.some(category => category.id === current) ? current : menu[0]?.id || null)
  }, [])

  const loadOrders = useCallback(async (token: string) => {
    const currentOrders = await api<Order[]>('/orders', token)
    setOrders(currentOrders)
  }, [])

  useEffect(() => {
    if (!user) return
    const token = user.token
    setError('')
    void Promise.all([
      loadMenuAndTables(token),
      canKitchen || canPos ? loadOrders(token) : Promise.resolve()
    ]).catch(reason => setError(reason instanceof Error ? translateError(reason.message) : 'No se pudieron cargar los datos del restaurante.'))
  }, [user, canKitchen, canPos, loadMenuAndTables, loadOrders])

  useEffect(() => {
    if (!user || !canReports || page !== 'reports') return
    void api<Report>('/reports/daily', user.token)
      .then(setReport)
      .catch(reason => setError(reason instanceof Error ? translateError(reason.message) : 'No se pudo cargar el informe.'))
  }, [user, canReports, page])

  useEffect(() => {
    if (!user || !canKitchen) return
    const connection = new HubConnectionBuilder()
      .withUrl(`${API_URL}/hubs/kitchen`, { accessTokenFactory: () => user.token })
      .withAutomaticReconnect()
      .configureLogging(LogLevel.Warning)
      .build()
    connection.on('OrderCreated', (order: Order) => setOrders(current => [order, ...current.filter(item => item.id !== order.id)]))
    connection.on('OrderStatusChanged', (change: { id: string; status: Status }) => {
      if (change.status === 'Completed') setOrders(current => current.filter(order => order.id !== change.id))
      else setOrders(current => current.map(order => order.id === change.id ? { ...order, status: change.status } : order))
    })
    let disposed = false
    void connection.start()
      .then(async () => {
        if (disposed) await connection.stop()
      })
      .catch(reason => {
        if (!disposed)
          setError(reason instanceof Error ? `No se pudo conectar con cocina: ${translateError(reason.message)}` : 'No se pudo conectar con cocina.')
      })
    return () => {
      disposed = true
      if (connection.state !== HubConnectionState.Connecting)
        void connection.stop()
    }
  }, [user, canKitchen])

  useEffect(() => {
    if (!user) return
    const connection = new HubConnectionBuilder()
      .withUrl(`${API_URL}/hubs/updates`, { accessTokenFactory: () => user.token })
      .withAutomaticReconnect()
      .configureLogging(LogLevel.Warning)
      .build()
    const refreshWorkspace = () => {
      void loadMenuAndTables(user.token)
        .catch(reason => setError(reason instanceof Error ? translateError(reason.message) : 'No se pudieron actualizar los datos del restaurante.'))
    }
    connection.on('MenuChanged', refreshWorkspace)
    connection.on('TablesChanged', refreshWorkspace)
    connection.on('TableChanged', refreshWorkspace)
    connection.on('TableLockChanged', refreshWorkspace)
    connection.on('ReservationsChanged', () => setReservationsTick(value => value + 1))
    connection.on('OrdersChanged', () => {
      if (canKitchen || canPos)
        void loadOrders(user.token).catch(reason => setError(reason instanceof Error ? translateError(reason.message) : 'No se pudieron actualizar los pedidos.'))
    })
    let disposed = false
    void connection.start()
      .then(async () => {
        if (disposed) await connection.stop()
      })
      .catch(reason => {
        if (!disposed)
          setError(reason instanceof Error ? `No se pudo conectar con el espacio de trabajo: ${translateError(reason.message)}` : 'No se pudo conectar con el espacio de trabajo.')
      })
    // La ocupación por reservas cambia con el tiempo sin que haya eventos: refresca cada minuto.
    const refreshTimer = window.setInterval(refreshWorkspace, 60_000)
    return () => {
      disposed = true
      window.clearInterval(refreshTimer)
      if (connection.state !== HubConnectionState.Connecting)
        void connection.stop()
    }
  }, [user, canKitchen, canPos, loadMenuAndTables, loadOrders])

  const filteredItems = useMemo(() => {
    const items = categories.flatMap(category => category.items.map(item => ({ ...item, categoryId: category.id })))
      .filter(item => item.isAvailable && (!selectedCategory || item.categoryId === selectedCategory))
    return search.trim() ? categories.flatMap(category => category.items).filter(item =>
      item.isAvailable && item.name.toLowerCase().includes(search.trim().toLowerCase())
    ) : items
  }, [categories, search, selectedCategory])
  const subtotalCents = cart.reduce((sum, line) => sum + toCents(line.item.price) * line.quantity, 0)
  const discountCents = Math.min(subtotalCents, discountType === 'Percent'
    ? Math.round(subtotalCents * Math.max(0, Math.min(100, discountValue)) / 100)
    : Math.max(0, toCents(discountValue)))
  const subtotal = subtotalCents / 100
  const discount = discountCents / 100
  const total = (subtotalCents - discountCents) / 100

  async function authenticate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setLoginError('')
    try {
      const url = authMode === 'register' ? '/api/auth/register' : '/api/auth/login'
      const payload = authMode === 'register'
        ? { restaurantName, username: loginName, password: loginPassword }
        : { username: loginName, password: loginPassword }
      const authResponse = await fetch(`${API_URL}${url}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })
      if (!authResponse.ok) {
        const body = await authResponse.json().catch(() => null) as { title?: string; error?: string; errors?: Record<string, string[]> } | null
        throw new Error(translateError(body?.error || body?.title || Object.values(body?.errors || {}).flat().join(' ') || 'No se pudo iniciar sesión ni registrar el restaurante.'))
      }
      const session = await authResponse.json() as User
      setUser(session)
      sessionStorage.setItem('mesa-session', JSON.stringify(session))
      setPage(homePageFor(session))
      setLoginPassword('')
      setRestaurantName('')
    } catch (reason) {
      setLoginError(reason instanceof Error ? translateError(reason.message) : 'No se pudo iniciar sesión ni registrar el restaurante.')
    }
  }

  // "Ver como este rol": el administrador guarda su sesión, entra con un token de 1 hora con los permisos de ese rol y puede volver.
  function startPreview(session: User) {
    if (user) sessionStorage.setItem('mesa-session-admin', JSON.stringify(user))
    const preview = { ...session, isPreview: true }
    sessionStorage.setItem('mesa-session', JSON.stringify(preview))
    setUser(preview)
    setError('')
    setPage(homePageFor(preview))
  }
  function exitPreview() {
    let original: User | null = null
    try { original = JSON.parse(sessionStorage.getItem('mesa-session-admin') || 'null') as User | null } catch { original = null }
    sessionStorage.removeItem('mesa-session-admin')
    if (!original?.token) { signOut(); return }
    sessionStorage.setItem('mesa-session', JSON.stringify(original))
    setUser(original)
    setError('')
    setPage('setup')
  }
  function signOut() {
    sessionStorage.removeItem('mesa-session-admin')
    sessionStorage.removeItem('mesa-session')
    setUser(null)
    setCategories([])
    setTables([])
    setOrders([])
    setCart([])
  }

  function addToCart(item: MenuItem) {
    setCart(current => {
      const existing = current.find(line => line.item.id === item.id)
      return existing
        ? current.map(line => line.item.id === item.id ? { ...line, quantity: line.quantity + 1 } : line)
        : [...current, { item, quantity: 1, notes: '' }]
    })
  }

  async function checkout(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!user || activePendingPayment || cart.length === 0 || (orderType === 'DineIn' && !tableId)) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const order = await api<Order>('/orders', user.token, {
        method: 'POST',
        body: JSON.stringify({
          type: orderType,
          tableId: orderType === 'DineIn' ? tableId : null,
          items: cart.map(line => ({ menuItemId: line.item.id, quantity: line.quantity, notes: line.notes })),
          discountType: discountValue > 0 ? discountType : null,
          discountValue: discountValue > 0 ? discountValue : 0
        })
      })
      const pending = { id: order.id, number: order.number, method: paymentMethod, restaurantId: user.restaurantId }
      setPendingPayment(pending)
      sessionStorage.setItem('mesa-pending-payment', JSON.stringify(pending))
      setCart([])
      setOrderType('QuickSale')
      setDiscountType('Fixed')
      setDiscountValue(0)
      setTableId('')
      setPaymentMethod('Cash')
      setMessage(`Pedido n.º ${order.number} creado correctamente.`)
      await recordPayment(pending)
    } catch (reason) {
      setError(reason instanceof Error ? translateError(reason.message) : 'No se pudo completar el pedido.')
    } finally {
      setBusy(false)
    }

  }

  async function recordPayment(pending: PendingPayment) {
    if (!user) return
    setError('')
    try {
      await api(`/orders/${pending.id}/checkout`, user.token, {
        method: 'POST',
        body: JSON.stringify({ method: pending.method })
      })
    } catch (reason) {
      setError(`El pedido n.º ${pending.number} se creó, pero no se pudo confirmar el pago. Reinténtalo abajo; se reutilizará el pedido existente. ${reason instanceof Error ? translateError(reason.message) : ''}`)
      return
    }
    setPendingPayment(null)
    sessionStorage.removeItem('mesa-pending-payment')
    setMessage(`El pedido n.º ${pending.number} se envió a cocina y quedó pagado.`)
    try {
      await Promise.all([loadMenuAndTables(user.token), canKitchen ? loadOrders(user.token) : Promise.resolve()])
    } catch (reason) {
      setError(`Se registró el pago del pedido n.º ${pending.number}, pero no se pudieron actualizar los datos. ${reason instanceof Error ? translateError(reason.message) : ''}`)
    }
  }

  async function retryPayment() {
    if (!activePendingPayment) return
    setBusy(true)
    try { await recordPayment(activePendingPayment) }
    finally { setBusy(false) }
  }

  async function checkoutCustomerOrder(order: Order) {
    if (!user || activePendingPayment || busy) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await api(`/orders/${order.id}/checkout`, user.token, {
        method: 'POST',
        body: JSON.stringify({ method: paymentMethod })
      })
      setMessage(`El pago del pedido n.º ${order.number} quedó registrado.`)
      await loadOrders(user.token)
    } catch (reason) {
      setError(reason instanceof Error ? translateError(reason.message) : 'No se pudo registrar el pago del pedido.')
    } finally {
      setBusy(false)
    }
  }

  async function updateStatus(order: Order, next: Status) {
    if (!user) return
    setError('')
    try {
      const response = await api<{ status: Status }>(`/orders/${order.id}/status`, user.token, {
        method: 'PATCH',
        body: JSON.stringify({ status: next })
      })
      if (response.status === 'Completed') setOrders(current => current.filter(item => item.id !== order.id))
      else setOrders(current => current.map(item => item.id === order.id ? { ...item, status: response.status } : item))
    } catch (reason) {
      setError(reason instanceof Error ? translateError(reason.message) : 'No se pudo actualizar el estado del pedido.')
    }
  }

  async function loadReport() {
    if (!user) return
    setError('')
    try { setReport(await api<Report>('/reports/daily', user.token)) }
    catch (reason) { setError(reason instanceof Error ? translateError(reason.message) : 'No se pudo cargar el informe.') }
  }

  if (!user) {
    return <main className="login-shell">
      <div className="login-layout">
        <form className="login-card" onSubmit={authenticate}>
          <div className="login-brand"><div className="brand-mark">M</div><span>Mesa Cloud</span></div>
          <p className="eyebrow">{authMode === 'login' ? 'QUÉ BUENO TENERTE DE VUELTA' : 'UN NUEVO COMIENZO'}</p>
          <h1>{authMode === 'login' ? 'Tu restaurante te espera.' : 'Tu próximo capítulo empieza aquí.'}</h1>
          <p className="muted">{authMode === 'login' ? 'Entra y pongamos todo en marcha.' : 'Crea el espacio de tu restaurante y la cuenta de administrador.'}</p>
          {authMode === 'register' && <label>Nombre del restaurante<input autoComplete="organization" value={restaurantName} onChange={event => setRestaurantName(event.target.value)} maxLength={120} required /></label>}
          <label>Nombre de usuario<input autoComplete="username" value={loginName} onChange={event => setLoginName(event.target.value)} minLength={authMode === 'register' ? 3 : undefined} maxLength={80} pattern={authMode === 'register' ? '[A-Za-z0-9._\\x2d]+' : undefined} title={authMode === 'register' ? 'Usa entre 3 y 80 letras, números, puntos, guiones o guiones bajos.' : undefined} required /></label>
          <label>Contraseña<PasswordInput autoComplete={authMode === 'login' ? 'current-password' : 'new-password'} value={loginPassword} onChange={event => setLoginPassword(event.target.value)} minLength={authMode === 'register' ? 12 : undefined} maxLength={256} required /></label>
          {authMode === 'register' && <p className="password-hint">Usa al menos 12 caracteres. Esta cuenta será la administradora del restaurante.</p>}
          {loginError && <div className="alert error">{loginError}</div>}
          <button className="button primary full" type="submit">{authMode === 'login' ? 'Iniciar sesión' : 'Crear restaurante'} <span>→</span></button>
          <button className="auth-toggle" type="button" onClick={() => { setAuthMode(current => current === 'login' ? 'register' : 'login'); setLoginError('') }}>
            {authMode === 'login' ? '¿Eres nuevo/a? Registra tu restaurante' : '¿Ya tienes una cuenta? Inicia sesión'}
          </button>
          <a className="customer-entry-link" href="/cliente">¿Vienes a pedir? <strong>Entra al espacio para clientes →</strong></a>
          <p className="login-footnote">Hecho para que el servicio fluya.</p>
        </form>
        <aside className="login-showcase" aria-label="Una mejor forma de llevar tu restaurante">
          <div className="showcase-orbit orbit-one" /><div className="showcase-orbit orbit-two" />
          <div className="showcase-topline"><span className="showcase-star">✳</span> SERVICIO CON CALMA</div>
          <div className="showcase-plate"><span>✳</span><i /><b /></div>
          <div className="showcase-copy">
            <p className="eyebrow">TODO EN SU PUNTO</p>
            <h2>Un buen servicio se nota en cada detalle.</h2>
            <p>Pedidos, equipo y cocina, en sintonía para que tú te ocupes de lo que más importa.</p>
          </div>
          <div className="showcase-footer"><span>MENÚ</span><i /><span>COCINA</span><i /><span>VENTAS</span></div>
        </aside>
      </div>
    </main>
  }

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark small">M</div><div><strong>{user.restaurantName}</strong><span>Mesa Cloud · Punto de venta</span></div></div>
      <div className="workspace-label">ESPACIO DE TRABAJO</div>
      <nav>
        {canPos && <button className={page === 'pos' ? 'nav-link active' : 'nav-link'} onClick={() => setPage('pos')}><span><NavIcon name="pos" /></span> Punto de venta</button>}
        <button className={page === 'tables' ? 'nav-link active' : 'nav-link'} onClick={() => setPage('tables')}><span><NavIcon name="tables" /></span> Mesas</button>
        {canMenu && <button className={page === 'menu' ? 'nav-link active' : 'nav-link'} onClick={() => setPage('menu')}><span><NavIcon name="menu" /></span> Menú</button>}
        {canKitchen && <button className={page === 'kitchen' ? 'nav-link active' : 'nav-link'} onClick={() => setPage('kitchen')}><span><NavIcon name="kitchen" /></span> Pantalla de cocina <i>{orders.length}</i></button>}
        {canReports && <button className={page === 'reports' ? 'nav-link active' : 'nav-link'} onClick={() => { setPage('reports'); void loadReport() }}><span><NavIcon name="reports" /></span> Informes diarios</button>}
        {canCustomers && <button className={page === 'customers' ? 'nav-link active' : 'nav-link'} onClick={() => setPage('customers')}><span><NavIcon name="customers" /></span> Clientes</button>}
        {isAdmin && <button className={page === 'setup' ? 'nav-link active' : 'nav-link'} onClick={() => setPage('setup')}><span><NavIcon name="setup" /></span> Configuración</button>}
        <button className={page === 'account' ? 'nav-link active' : 'nav-link'} onClick={() => setPage('account')}><span><NavIcon name="account" /></span> Cuenta</button>
      </nav>
      <div className="sidebar-bottom"><div className="avatar">{user.username.slice(0, 1).toUpperCase()}</div><div className="user-meta"><strong>{user.username}</strong><span>{roleDisplayName(user)}</span></div><button className="icon-button" title="Cerrar sesión" aria-label="Cerrar sesión" onClick={signOut}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4M16 8l4 4-4 4M20 12H9" /></svg></button></div>
    </aside>

    <main className="main-content">
      {user.isPreview && <div className="preview-banner" role="status">
        <span><strong>Vista previa:</strong> estás usando la aplicación como «{roleDisplayName(user)}». Lo que hagas aquí es real.</span>
        <button type="button" className="button secondary" onClick={exitPreview}>Volver a administrador</button>
      </div>}
      <header className="topbar">
        <div><p className="eyebrow">OPERACIÓN DEL RESTAURANTE</p><h1>{page === 'pos' ? 'Punto de venta' : page === 'tables' ? 'Mesas' : page === 'menu' ? 'Menú' : page === 'kitchen' ? 'Pantalla de cocina' : page === 'reports' ? 'Informe diario' : page === 'customers' ? 'Clientes' : page === 'setup' ? 'Configuración del restaurante' : 'Mi cuenta'}</h1></div>
        <div className="topbar-status"><span className="live-dot" /> Espacio activo <span className="date-label">{new Date().toLocaleDateString('es', { weekday: 'short', month: 'short', day: 'numeric' })}</span></div>
      </header>
      {error && <div className="alert error" role="alert">{error}<button onClick={() => setError('')}>×</button></div>}
      {message && <div className="alert success" role="status">{message}<button onClick={() => setMessage('')}>×</button></div>}
      {activePendingPayment && canPos && <div className="alert error" role="alert"><span>El pago del pedido n.º {activePendingPayment.number} está pendiente. Al reintentarlo se usará el pedido existente.</span><button className="button secondary" disabled={busy} onClick={() => void retryPayment()}>{busy ? 'Reintentando…' : 'Reintentar pago'}</button></div>}
      {page === 'pos' && canPos && <section className="pos-layout">
        <div className="menu-panel">
          <div className="section-heading"><div><p className="eyebrow">MENÚ</p><h2>¿Qué vamos a servir?</h2></div><div className="search-wrap"><span>⌕</span><input aria-label="Buscar en el menú" placeholder="Buscar en el menú" value={search} onChange={event => setSearch(event.target.value)} /></div></div>
          <div className="category-row">
            <button className={!selectedCategory ? 'chip selected' : 'chip'} onClick={() => setSelectedCategory(null)}>Todos</button>
            {categories.map(category => <button key={category.id} className={selectedCategory === category.id ? 'chip selected' : 'chip'} onClick={() => { setSelectedCategory(category.id); setSearch('') }}>{category.name}</button>)}
          </div>
          <div className="menu-grid">
            {filteredItems.map(item => <button key={item.id} className="menu-card" onClick={() => addToCart(item)}>
              <span className="item-emoji"><DishImage url={item.imageUrl} name={item.name} /></span><span className="item-name">{item.name}</span><span className="item-description">{item.description || 'Recién preparado'}</span><strong>{money(item.price)}</strong>
            </button>)}
            {filteredItems.length === 0 && <div className="empty-state">Todavía no hay productos disponibles en esta categoría.</div>}
          </div>
        </div>
        <form className="cart-panel" onSubmit={checkout}>
          <div className="cart-title"><div><p className="eyebrow">PEDIDO ACTUAL</p><h2>Tu pedido <span className="count-badge">{cart.reduce((sum, line) => sum + line.quantity, 0)}</span></h2></div><button type="button" className="text-button" onClick={() => setCart([])}>Vaciar</button></div>
          <div className="order-options">
            <label>Tipo de pedido<select value={orderType} onChange={event => { setOrderType(event.target.value as OrderType); setTableId('') }}>
              <option value="QuickSale">Venta rápida</option><option value="DineIn">En mesa</option><option value="Takeaway">Para llevar</option><option value="Delivery">Domicilio</option>
            </select></label>
            {orderType === 'DineIn' && <label>Mesa<select value={tableId} onChange={event => setTableId(event.target.value)} required>
              <option value="">Elige una mesa</option>{tables.filter(table => table.isActive && !table.isOccupied).map(table => <option key={table.id} value={table.id}>{table.name} · {table.seats} puestos</option>)}
            </select></label>}
          </div>
          <div className="cart-lines">
            {cart.map(line => <div key={line.item.id} className="cart-line">
              <div className="cart-line-top"><div><strong>{line.item.name}</strong><span>{money(line.item.price)} por unidad</span></div><strong>{money(line.item.price * line.quantity)}</strong></div>
              <div className="cart-line-bottom"><div className="quantity-control"><button type="button" aria-label="Restar una unidad" onClick={() => setCart(current => current.flatMap(entry => entry.item.id !== line.item.id ? [entry] : entry.quantity > 1 ? [{ ...entry, quantity: entry.quantity - 1 }] : []))}>−</button><span>{line.quantity}</span><button type="button" aria-label="Agregar una unidad" disabled={line.quantity >= 1000} onClick={() => setCart(current => current.map(entry => entry.item.id === line.item.id ? { ...entry, quantity: Math.min(1000, entry.quantity + 1) } : entry))}>+</button></div><input aria-label={`Notas para ${line.item.name}`} placeholder="Agregar una nota..." maxLength={300} value={line.notes} onChange={event => setCart(current => current.map(entry => entry.item.id === line.item.id ? { ...entry, notes: event.target.value } : entry))} /></div>
            </div>)}
            {cart.length === 0 && <div className="cart-empty"><span>🧾</span><strong>Tu pedido está vacío</strong><p>Toca un producto del menú para agregarlo.</p></div>}
          </div>
          <div className="checkout">
            <div className="discount-row"><span>Descuento</span><div className="discount-controls"><select aria-label="Tipo de descuento" value={discountType} onChange={event => setDiscountType(event.target.value as 'Fixed' | 'Percent')}><option value="Fixed">Importe</option><option value="Percent">%</option></select><input aria-label="Valor del descuento" type="number" min="0" max={discountType === 'Percent' ? 100 : undefined} step="0.01" value={discountValue} onChange={event => setDiscountValue(Number(event.target.value))} /></div></div>
            <div className="discount-row"><span>Subtotal</span><span>{money(subtotal)}</span></div>
            <div className="discount-row"><span>Descuento</span><span>− {money(discount)}</span></div>
            <div className="total-row"><span>Total</span><strong>{money(total)}</strong></div>
            <div className="payment-toggle"><button type="button" className={paymentMethod === 'Cash' ? 'payment-option active' : 'payment-option'} onClick={() => setPaymentMethod('Cash')}>Efectivo</button><button type="button" className={paymentMethod === 'Card' ? 'payment-option active' : 'payment-option'} onClick={() => setPaymentMethod('Card')}>Tarjeta</button></div>
            <button className="button primary full checkout-button" type="submit" disabled={busy || activePendingPayment !== null || cart.length === 0 || (orderType === 'DineIn' && !tableId)}>{busy ? 'Procesando…' : activePendingPayment ? 'Resuelve primero el pago pendiente' : 'Enviar a cocina y cobrar'} <span>→</span></button>
            <p className="secure-note">Solo se registra el pago. No se guardan datos de tarjetas.</p>
          </div>
        </form>
      </section>}

      {page === 'kitchen' && canKitchen && <section className="content-section">
        <div className="section-heading"><div><p className="eyebrow">COLA EN TIEMPO REAL</p><h2>Pedidos activos <span className="count-badge">{orders.length}</span></h2></div><span className="live-pill"><span className="live-dot" /> Conectado en vivo</span></div>
        <div className="kitchen-grid">
          {orders.map(order => <article key={order.id} className={`kitchen-card status-${order.status.toLowerCase()}`}>
            <div className="kitchen-card-head"><div><span className="order-number">N.º {order.number}</span><span className="order-type">{order.type === 'DineIn' ? tables.find(table => table.id === order.tableId)?.name || 'En mesa' : orderTypeLabels[order.type]}</span></div><span className="status-pill">{statusLabels[order.status]}</span></div>
            <p className="order-time">{new Date(order.createdAt).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })}</p>
            {order.customerName && <p className="kitchen-customer">{order.customerName} · {order.customerPhone}{order.fulfillmentDetails && <><br />Entrega: {order.fulfillmentDetails}</>}</p>}
            <div className="kitchen-items">{order.items.map((item, index) => <div key={`${item.menuItemId}-${index}`} className="kitchen-item"><strong>{item.quantity}×</strong><div><b>{item.name}</b>{item.notes && <span className="item-note">{item.notes}</span>}</div></div>)}</div>
            <div className="kitchen-card-footer"><strong>{money(order.total)}</strong>{canUpdateKitchen && order.status !== 'Served' && <button className="button primary" onClick={() => void updateStatus(order, ({ Pending: 'Preparing', Preparing: 'Ready', Ready: 'Served' } as const)[order.status as 'Pending' | 'Preparing' | 'Ready'])}>{({ Pending: 'Empezar a preparar', Preparing: 'Marcar como listo', Ready: 'Marcar como entregado' } as Record<string, string>)[order.status]}</button>}</div>
          </article>)}
          {orders.length === 0 && <div className="empty-state wide">Todo al día. Los pedidos nuevos aparecerán aquí al instante.</div>}
        </div>
      </section>}

      {page === 'pos' && canPos && orders.some(order => order.customerName) && <section className="customer-orders">
        <div className="section-heading"><div><p className="eyebrow">PEDIDOS DEL MENÚ PÚBLICO</p><h2>Pedidos de clientes</h2><p className="muted">Registra el pago en el restaurante o al entregar el pedido.</p></div></div>
        <div className="customer-orders-list">
          {orders.filter(order => order.customerName).map(order => <article className="customer-order-card" key={order.id}>
            <div className="customer-order-heading"><div><strong>Pedido n.º {order.number} · {orderTypeLabels[order.type]}</strong><span>{order.customerName} · {order.customerPhone}</span></div><b>{money(order.total)}</b></div>
            <p>{order.items.map(item => `${item.quantity}× ${item.name}`).join(' · ')}</p>
            <OrderTracking order={order} />
            <div><span className="status-pill">{statusLabels[order.status]} · {order.isPaid ? 'Pagado' : 'Pendiente de pago'}</span>
              {!order.isPaid && <button className="button secondary" type="button" disabled={busy || activePendingPayment !== null} onClick={() => void checkoutCustomerOrder(order)}>Registrar pago ({paymentMethod === 'Cash' ? 'efectivo' : 'tarjeta'})</button>}
            </div>
          </article>)}
        </div>
      </section>}

      {page === 'reports' && canReports && <section className="content-section">
        <div className="section-heading"><div><p className="eyebrow">RESUMEN DE VENTAS</p><h2>Rendimiento de hoy</h2></div><button className="button secondary" onClick={() => void loadReport()}>Actualizar informe</button></div>
        {report ? <div className="report-grid">
          <article className="metric-card dark"><span>Ventas netas</span><strong>{money(report.revenue)}</strong><small>{report.orders} pedidos completados</small></article>
          <article className="metric-card"><span>Efectivo</span><strong>{money(report.cash)}</strong><small>Pagos en efectivo registrados</small></article>
          <article className="metric-card"><span>Tarjeta</span><strong>{money(report.card)}</strong><small>Pagos con tarjeta registrados</small></article>
          <article className="metric-card"><span>Descuentos</span><strong>{money(report.discounts)}</strong><small>Aplicados a pedidos completados</small></article>
        </div> : <div className="empty-state">Cargando el informe de hoy…</div>}
      </section>}

      {page === 'tables' && <TablesPage user={user} tables={tables} reservationsTick={reservationsTick} canEdit={userCan(user, 'floorplan.edit')} canManage={userCan(user, 'reservations.manage')} canReserve={userCan(user, 'reservations.table')} canOccupy={userCan(user, 'tables.occupy')} onRefresh={() => void loadMenuAndTables(user.token)} onError={setError} />}
      {page === 'menu' && canMenu && <MenuPanel user={user} categories={categories} onRefresh={() => void loadMenuAndTables(user.token)} onError={setError} />}
      {page === 'setup' && isAdmin && <SetupPanel user={user} onError={setError} onPreview={startPreview} />}
      {page === 'customers' && canCustomers && <CustomersPanel user={user} onError={setError} />}
      {page === 'account' && <AccountPanel user={user} onError={setError} onChanged={signOut} />}
    </main>
  </div>
}

function AccountPanel({ user, onError, onChanged }: { user: User; onError: (message: string) => void; onChanged: () => void }) {
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  async function changePassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setNotice('')
    onError('')
    try {
      await api('/auth/change-password', user.token, {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword })
      })
      setNotice('Contraseña cambiada. Inicia sesión de nuevo con tu nueva contraseña.')
      setCurrentPassword('')
      setNewPassword('')
      window.setTimeout(onChanged, 1200)
    } catch (reason) {
      onError(reason instanceof Error ? translateError(reason.message) : 'No se pudo cambiar la contraseña.')
    } finally {
      setBusy(false)
    }
  }
  return <section className="content-section">
    <div className="section-heading"><div><p className="eyebrow">SEGURIDAD DE LA CUENTA</p><h2>{user.username} <span className="role-chip">{roleDisplayName(user)}</span></h2></div></div>
    {notice && <div className="alert success">{notice}</div>}
    <form className="setup-card password-card" onSubmit={changePassword}>
      <h3>Cambiar contraseña</h3><p className="muted">Usa al menos 12 caracteres. Se cerrará tu sesión después del cambio.</p>
      <label>Contraseña actual<input type="password" autoComplete="current-password" value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} required /></label>
      <label>Nueva contraseña<input type="password" autoComplete="new-password" minLength={12} maxLength={256} value={newPassword} onChange={event => setNewPassword(event.target.value)} required /></label>
      <button className="button primary" disabled={busy}>{busy ? 'Guardando…' : 'Cambiar contraseña'}</button>
    </form>
  </section>
}

// Foto del producto; si no hay imagen o falla al cargar, muestra un recuadro con la inicial del plato.
function DishImage({ url, name }: { url: string | null; name: string }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [url])
  if (url && !failed) return <img src={url} alt={name} loading="lazy" onError={() => setFailed(true)} />
  const hue = [...name].reduce((sum, character) => sum + character.charCodeAt(0), 0) % 360
  return <span className="dish-placeholder" aria-hidden="true" style={{ background: `hsl(${hue} 55% 90%)`, color: `hsl(${hue} 45% 28%)` }}>{name.trim().slice(0, 1).toUpperCase() || '🍽️'}</span>
}

// Íconos del menú (SVG propios, heredan el color del texto)
const navIconPaths: Record<string, React.ReactNode> = {
  pos: <><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /><path d="M7 9h6M7 12h3" /></>,
  tables: <><circle cx="12" cy="12" r="5" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></>,
  kitchen: <><path d="M6 3v8a3 3 0 0 0 3 3v7M9 3v6M12 3v6" /><path d="M17 3c-2 1-3 4-3 7 0 2 1 3 3 3v8" /></>,
  reports: <><path d="M4 20V10M10 20V4M16 20v-8M22 20H2" /></>,
  customers: <><circle cx="9" cy="8" r="3.2" /><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" /><circle cx="17.5" cy="9" r="2.4" /><path d="M17 14.2c2.7.2 4.5 2.2 4.5 5.3" /></>,
  menu: <><path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3V4z" /><path d="M5 17a3 3 0 0 1 3-3h11" /></>,
  setup: <><circle cx="12" cy="12" r="3" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1" /></>,
  account: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" /></>
}
function NavIcon({ name }: { name: keyof typeof navIconPaths }) {
  return <svg className="nav-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{navIconPaths[name]}</svg>
}

// Escala un lienzo de tamaño fijo para que quepa en el ancho disponible. Incluye zoom (+, −, Ajustar) y
// expone --plan-scale para que los textos del plano no bajen de un tamaño legible.
function FitScale({ width, height, minScale = 0.2, className, children }: {
  width: number; height: number; minScale?: number; className?: string; children: React.ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState(1)
  const [zoom, setZoom] = useState(1)
  useEffect(() => {
    const element = ref.current
    if (!element) return
    const update = () => setFit(Math.max(minScale, Math.min(1, element.clientWidth / width)))
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [width, minScale])
  const scale = Math.min(fit * zoom, 2.5)
  const zoomBy = (factor: number) => setZoom(current => Math.max(1, Math.min(4, Math.round(current * factor * 100) / 100)))
  return <div className="fit-scale">
    <div ref={ref} className={className}>
      <div style={{ width: width * scale, height: height * scale }}>
        <div style={{ width, height, transform: `scale(${scale})`, transformOrigin: 'top left', ['--plan-scale' as string]: scale }}>{children}</div>
      </div>
    </div>
    <div className="fit-zoom" role="group" aria-label="Zoom del plano">
      <button type="button" aria-label="Alejar" onClick={() => zoomBy(1 / 1.4)} disabled={zoom <= 1}>−</button>
      <button type="button" aria-label="Ajustar al ancho" onClick={() => setZoom(1)} disabled={zoom === 1}>Ajustar</button>
      <button type="button" aria-label="Acercar" onClick={() => zoomBy(1.4)} disabled={fit * zoom >= 2.5}>＋</button>
    </div>
  </div>
}

const reservationStatusLabels: Record<CustomerReservation['status'], string> = {
  Pending: 'Pendiente', Confirmed: 'Confirmada', Declined: 'Rechazada', Cancelled: 'Cancelada'
}
function CustomerReservationsDashboard({ reservations, busy = false, onRefresh, scopeText, showRestaurant = false }: {
  reservations: CustomerReservation[]
  busy?: boolean
  onRefresh?: () => void
  scopeText: string
  showRestaurant?: boolean
}) {
  type CustomerReservationFilter = 'All' | CustomerReservation['status']
  const [filter, setFilter] = useState<CustomerReservationFilter>('All')
  const counts: Record<CustomerReservation['status'], number> = {
    Pending: reservations.filter(item => item.status === 'Pending').length,
    Confirmed: reservations.filter(item => item.status === 'Confirmed').length,
    Declined: reservations.filter(item => item.status === 'Declined').length,
    Cancelled: reservations.filter(item => item.status === 'Cancelled').length
  }
  const filtered = filter === 'All' ? reservations : reservations.filter(item => item.status === filter)
  const filters: [CustomerReservationFilter, string, string][] = [
    ['All', 'Todas', 'all'],
    ['Pending', 'Pendientes', 'pending'],
    ['Confirmed', 'Confirmadas', 'confirmed'],
    ['Declined', 'Rechazadas', 'declined'],
    ['Cancelled', 'Canceladas', 'cancelled']
  ]
  return <section className="customer-orders customer-reservation-dashboard">
    <div className="section-heading">
      <div><p className="eyebrow">TU CUENTA</p><h2>Mis reservas</h2><p className="muted">{scopeText}</p></div>
      {onRefresh && <button type="button" className="button secondary" onClick={onRefresh} disabled={busy}>{busy ? 'Actualizando…' : 'Actualizar'}</button>}
    </div>
    <div className="customer-reservation-summary" aria-label="Resumen de reservas por estado">
      {filters.map(([status, label, tone]) => {
        const count = status === 'All' ? reservations.length : counts[status]
        return <button type="button" key={status} className={`customer-reservation-summary-card ${tone} ${filter === status ? 'active' : ''}`} onClick={() => setFilter(status)} aria-pressed={filter === status}>
          <span aria-hidden="true">{tone === 'pending' ? '◷' : tone === 'confirmed' ? '✓' : tone === 'declined' ? '×' : tone === 'cancelled' ? '—' : '≡'}</span>
          <strong>{count}</strong><small>{label}</small>
        </button>
      })}
    </div>
    {filtered.length === 0
      ? <p className="muted customer-reservation-empty">No hay reservas en este estado.</p>
      : <div className="customer-reservation-list">
          {filtered.map(reservation => <article className={`customer-reservation-card ${reservation.status.toLowerCase()}`} key={reservation.id}>
            <div className="customer-reservation-card-top">
              <div>
                {showRestaurant && <p className="eyebrow">{reservation.restaurantName || 'Restaurante'}</p>}
                <h3>{reservation.tableName || 'Mesa por asignar'}</h3>
              </div>
              <span className={`customer-reservation-status ${reservation.status.toLowerCase()}`}>{reservationStatusLabels[reservation.status]}</span>
            </div>
            <div className="customer-reservation-meta">
              <span><b aria-hidden="true">◷</b>{new Date(reservation.requestedAt).toLocaleString('es', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
              <span><b aria-hidden="true">♙</b>{reservation.partySize} {reservation.partySize === 1 ? 'persona' : 'personas'}</span>
            </div>
            {reservation.notes && <p className="customer-reservation-note"><span>Nota</span>{reservation.notes}</p>}
          </article>)}
        </div>}
  </section>
}
const RESERVATION_BLOCK_MS = 60 * 60_000

function TablesPage({ user, tables: rawTables, reservationsTick, canEdit, canManage, canReserve, canOccupy, onRefresh, onError }: {
  user: User
  tables: DiningTable[]
  reservationsTick: number
  canEdit: boolean
  canManage: boolean
  canReserve: boolean
  canOccupy: boolean
  onRefresh: () => void
  onError: (message: string) => void
}) {
  const [mode, setMode] = useState<'view' | 'edit' | 'reservations'>('view')
  const [objects, setObjects] = useState<FloorShape[]>([])
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [history, setHistory] = useState<CustomerReservation[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [showForm, setShowForm] = useState(false)
  const [guestName, setGuestName] = useState('')
  const [guestPhone, setGuestPhone] = useState('')
  const [guestEmail, setGuestEmail] = useState('')
  const emailEnabled = useEmailEnabled()
  const [reservationAt, setReservationAt] = useState(() => localDateTimeInput(new Date(Date.now() + 60 * 60_000)))
  const [partySize, setPartySize] = useState('2')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const reservationSubmitting = useRef(false)
  const [success, setSuccess] = useState('')
  const [cancelTarget, setCancelTarget] = useState<CustomerReservation | null>(null)
  const [toast, setToast] = useState('')
  const [clock, setClock] = useState(() => Date.now())
  const reservationLockTimer = useRef<number | null>(null)

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 3500)
    return () => window.clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    if (mode !== 'view') return
    void api<{ objects: FloorShape[] }>('/floor-plan', user.token)
      .then(plan => {
        const loaded = withExistingRooms(plan.objects || [], plan.objects || [])
        setObjects(loaded)
        setActiveRoomId(current => loaded.some(item => item.id === current) ? current : loaded.find(item => item.kind === 'room')?.id || null)
      })
      .catch(reason => onError(reason instanceof Error ? translateError(reason.message) : 'No se pudo cargar el plano.'))
  }, [user.token, onError, mode])

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!selectedId) return
    const renew = window.setInterval(() => {
      void api(`/tables/${selectedId}/reservation-lock/renew`, user.token, { method: 'POST' })
        .catch(() => setSelectedId(null))
    }, 120_000)
    reservationLockTimer.current = renew
    return () => {
      window.clearInterval(renew)
      reservationLockTimer.current = null
    }
  }, [selectedId, user.token])

  const tables = useMemo(() => withExistingRooms(rawTables, objects), [rawTables, objects])
  const rooms = objects.filter(item => item.kind === 'room')
  const activeRoom = rooms.find(room => room.id === activeRoomId) || rooms[0] || null
  const visibleTables = tables.filter(table => table.isVisibleInFloorPlan)
  const visibleObjects = objects.filter(item => !item.tableId || visibleTables.some(table => table.id === item.tableId))
  const selected = tables.find(table => table.id === selectedId) || null
  const floorHeight = Math.max(560, ...visibleObjects.map(item => item.y + item.height + 60), Math.ceil(Math.max(visibleTables.length, 12) / 5) * 160 + 80)

  const loadHistory = useCallback(async (tableId: string) => {
    setHistoryLoading(true)
    try {
      setHistory(await api<CustomerReservation[]>(`/tables/${tableId}/reservations`, user.token))
    } catch (reason) {
      onError(reason instanceof Error ? translateError(reason.message) : 'No se pudo cargar el historial de la mesa.')
    } finally {
      setHistoryLoading(false)
    }
  }, [user.token, onError])

  useEffect(() => {
    if (selectedId && canReserve) void loadHistory(selectedId)
    else setHistory([])
  }, [selectedId, reservationsTick, loadHistory, canReserve])

  const upcoming = history
    .filter(item => (item.status === 'Confirmed' || item.status === 'Pending') && new Date(item.requestedAt).getTime() + RESERVATION_BLOCK_MS >= clock)
    .sort((a, b) => new Date(a.requestedAt).getTime() - new Date(b.requestedAt).getTime())
  const past = history.filter(item => !upcoming.includes(item))
  const nextReservation = upcoming.find(item => item.status === 'Confirmed')

  function stateLabel(table: DiningTable) {
    return !table.isActive ? 'Inactiva' : table.isOccupied ? 'Ocupada' : table.isReservationLocked ? 'Siendo reservada' : table.isReserved ? 'Reservada' : 'Disponible'
  }
  function stateClass(table: DiningTable) {
    return table.isOccupied ? 'occupied' : table.isReservationLocked ? 'reservation-lock' : table.isReserved ? 'reserved' : ''
  }

  const detailRef = useRef<HTMLElement>(null)
  async function selectTable(table: DiningTable) {
    if (!canReserve) {
      setSelectedId(table.id)
      return
    }
    const selectedAt = new Date(reservationAt)
    const now = Date.now()
    const requestedAt = Number.isNaN(selectedAt.getTime()) || selectedAt.getTime() < now - 5 * 60_000
      ? new Date(now + 60 * 60_000)
      : selectedAt
    setReservationAt(localDateTimeInput(requestedAt))
    try {
      await api(`/tables/${table.id}/reservation-lock`, user.token, {
        method: 'POST',
        body: JSON.stringify({ requestedAt: requestedAt.toISOString() })
      })
      if (selectedId && selectedId !== table.id)
        await api(`/tables/${selectedId}/reservation-lock`, user.token, { method: 'DELETE' }).catch(() => {})
      setSelectedId(table.id)
    } catch (reason) {
      onError(reason instanceof Error ? translateError(reason.message) : 'La mesa está siendo reservada por otro usuario.')
      onRefresh()
      return
    }
    setShowForm(false)
    setSuccess('')
    // En pantallas angostas el panel queda debajo del plano: lo traemos a la vista.
    if (window.matchMedia('(max-width: 1180px)').matches)
      window.setTimeout(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }

  function openForm(table: DiningTable) {
    setReservationAt(localDateTimeInput(new Date(Date.now() + 60 * 60_000)))
    setPartySize(String(Math.min(2, table.seats)))
    setGuestName('')
    setGuestPhone('')
    setGuestEmail('')
    setNotes('')
    setSuccess('')
    setShowForm(true)
  }

  async function submitReservation(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selected || reservationSubmitting.current) return
    reservationSubmitting.current = true
    setBusy(true)
    onError('')
    try {
      await api(`/tables/${selected.id}/reservations`, user.token, {
        method: 'POST',
        body: JSON.stringify({
          name: guestName,
          phone: guestPhone,
          requestedAt: new Date(reservationAt).toISOString(),
          partySize: Number(partySize),
          notes,
          email: emailEnabled && guestEmail.trim() ? guestEmail.trim() : undefined,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
        })
      })
      setShowForm(false)
      setSuccess(`Reserva confirmada para ${guestName.trim()} en ${selected.name}.${emailEnabled && guestEmail.trim() ? ` Le enviamos la confirmación a ${guestEmail.trim()}.` : ''}`)
      setGuestName('')
      setGuestPhone('')
      setGuestEmail('')
      setReservationAt(localDateTimeInput(new Date(Date.now() + 60 * 60_000)))
      setPartySize(String(Math.min(2, selected.seats)))
      setNotes('')
      await loadHistory(selected.id)
      onRefresh()
    } catch (reason) {
      onError(reason instanceof Error ? translateError(reason.message) : 'No se pudo crear la reserva.')
    } finally {
      reservationSubmitting.current = false
      setBusy(false)
    }
  }

  function requestCancelReservation(reservation: CustomerReservation) {
    setCancelTarget(reservation)
  }

  async function confirmCancelReservation() {
    if (!selected || busy || !cancelTarget) return
    setBusy(true)
    onError('')
    try {
      await api(`/reservations/${cancelTarget.id}/cancel`, user.token, { method: 'POST' })
      setSuccess('Reserva cancelada.')
      setToast('Reserva cancelada.')
      setCancelTarget(null)
      await loadHistory(selected.id)
      onRefresh()
    } catch (reason) {
      onError(reason instanceof Error ? translateError(reason.message) : 'No se pudo cancelar la reserva.')
    } finally {
      setBusy(false)
    }
  }

  async function toggleOccupancy(table: DiningTable) {
    setBusy(true)
    onError('')
    try {
      await api(`/tables/${table.id}/occupancy`, user.token, {
        method: 'PUT',
        body: JSON.stringify({ isOccupied: !table.isOccupied })
      })
      setSuccess(`${table.name}: ${table.isOccupied ? 'disponible' : 'ocupada'}.`)
      onRefresh()
    } catch (reason) {
      onError(reason instanceof Error ? translateError(reason.message) : 'No se pudo cambiar el estado de la mesa.')
    } finally {
      setBusy(false)
    }
  }

  const reservationRow = (reservation: CustomerReservation, canCancel: boolean) => <article className="table-reservation" key={reservation.id}>
    <div>
      <strong>{reservation.name} · {reservation.partySize} {reservation.partySize === 1 ? 'persona' : 'personas'}</strong>
      <span>{new Date(reservation.requestedAt).toLocaleString('es')} · {reservation.phone}{reservation.contactEmail ? ` · ${reservation.contactEmail}` : ''}</span>
      <small>{reservation.source === 'Staff' ? 'Creada en el restaurante' : 'Creada por el cliente'}</small>
      {reservation.notes && <small>{reservation.notes}</small>}
    </div>
    <div className="table-reservation-actions">
      <span className={`reservation-status ${reservation.status.toLowerCase()}`}>{reservationStatusLabels[reservation.status]}</span>
      {canCancel && <button type="button" className="text-button" disabled={busy} onClick={() => requestCancelReservation(reservation)}>Cancelar</button>}
    </div>
  </article>

  const modeSwitch = (canEdit || canManage) && <div className="tables-mode-switch" role="tablist" aria-label="Secciones de mesas">
    <button type="button" role="tab" aria-selected={mode === 'view'} className={mode === 'view' ? 'active' : ''} onClick={() => setMode('view')}>Operación</button>
    {canManage && <button type="button" role="tab" aria-selected={mode === 'reservations'} className={mode === 'reservations' ? 'active' : ''} onClick={() => {
      if (selectedId) void api(`/tables/${selectedId}/reservation-lock`, user.token, { method: 'DELETE' }).catch(() => {})
      setSelectedId(null)
      setMode('reservations')
    }}>Reservas</button>}
    {canEdit && <button type="button" role="tab" aria-selected={mode === 'edit'} className={mode === 'edit' ? 'active' : ''} onClick={() => {
      if (selectedId) void api(`/tables/${selectedId}/reservation-lock`, user.token, { method: 'DELETE' }).catch(() => {})
      setSelectedId(null)
      setMode('edit')
    }}>Editar plano</button>}
  </div>

  if (mode === 'edit') return <section className="tables-page">
    {modeSwitch}
    <FloorPlanPanel user={user} tables={tables} onRefresh={onRefresh} onError={onError} />
  </section>

  if (mode === 'reservations') return <section className="tables-page">
    {modeSwitch}
    <ReservationsPanel user={user} reservationsTick={reservationsTick} onError={onError} />
  </section>

  return <section className="tables-page">
    {modeSwitch}
    <div className="tables-layout">
      <div className="tables-map">
        <div className="floor-room-tabs" role="tablist" aria-label="Salones">
          {rooms.map(room => <button key={room.id} type="button" role="tab" aria-selected={activeRoom?.id === room.id} className={activeRoom?.id === room.id ? 'active' : ''} onClick={() => setActiveRoomId(room.id)}>{room.label || 'Salón'}</button>)}
        </div>
        <FitScale className="floor-scroll" width={1100} height={floorHeight} minScale={0.2}>
          <div className="floor-canvas tables-canvas" style={{ height: floorHeight }}>
            {activeRoom && <div className="floor-room-frame" style={{ left: activeRoom.x, top: activeRoom.y, width: activeRoom.width, height: activeRoom.height }}><span>{activeRoom.label || 'Salón'}</span></div>}
            <div className="floor-door">ENTRADA</div>
            {visibleObjects.filter(item => item.kind !== 'room' && (item.roomId ?? rooms[0]?.id) === activeRoom?.id).map(item => {
              const linked = item.tableId ? tables.find(table => table.id === item.tableId) : null
              if (!linked) return <div key={item.id} className={`floor-object ${item.kind}`} style={{ left: item.x, top: item.y, width: item.width, height: item.height }}>
                <span className="floor-object-mark"><b aria-hidden="true">✳</b><strong>{item.label || 'Figura'}</strong>{item.seats ? <small>{item.seats} puestos</small> : <small>Elemento del salón</small>}</span>
              </div>
              return <button
                type="button"
                key={item.id}
                className={`floor-object ${item.kind} floor-table-object table-clickable ${stateClass(linked)} ${selectedId === linked.id ? 'selected' : ''}`}
                style={{ left: item.x, top: item.y, width: item.width, height: item.height }}
                onClick={() => selectTable(linked)}
                aria-label={`${linked.name}, ${linked.seats} puestos, ${stateLabel(linked)}`}
              >
                <span className="floor-table-icon">✳</span>
                <strong>{linked.isActive ? linked.name : 'Sin nombre'}</strong>
                <small>{linked.seats} puestos</small>
                <span className="floor-chair-ring" aria-hidden="true">{chairPositions(item.kind, linked.seats, item.width, item.height).map((position, index) => <i key={index} style={position} />)}</span>
                <i>{stateLabel(linked)}</i>
              </button>
            })}
            {visibleTables.filter(table => !objects.some(item => item.tableId === table.id) && (table.roomId ?? rooms[0]?.id) === activeRoom?.id).map(table => <button
              type="button"
              key={table.id}
              className={`floor-table ${table.shape} table-clickable ${stateClass(table)} ${!table.isActive ? 'inactive' : ''} ${selectedId === table.id ? 'selected' : ''}`}
              style={{ left: table.x ?? 42, top: table.y ?? 42 }}
              onClick={() => selectTable(table)}
              aria-label={`${table.name}, ${table.seats} puestos, ${stateLabel(table)}`}
            >
              <span className="floor-table-icon">✳</span>
              <strong>{table.isActive ? table.name : 'Sin nombre'}</strong>
              <small>{table.seats} puestos</small>
              <span className="floor-chair-ring" aria-hidden="true">{chairPositions(table.shape === 'round' ? 'circle' : 'rectangle', table.seats, table.shape === 'round' ? 106 : 120, table.shape === 'round' ? 106 : 96).map((chair, index) => <i key={index} style={chair} />)}</span>
              <i>{stateLabel(table)}</i>
            </button>)}
            {visibleTables.length === 0 && <div className="floor-empty">Todavía no hay mesas en el plano. Créalas en la pestaña Editar plano.</div>}
          </div>
        </FitScale>
        <div className="floor-legend"><span><i className="legend-dot available" /> Disponible</span><span><i className="legend-dot reserved" /> Reservada</span><span><i className="legend-dot occupied" /> Ocupada</span></div>
      </div>

      <aside className="table-detail" aria-live="polite" ref={detailRef}>
        {!selected ? <div className="table-detail-empty"><strong>Elige una mesa</strong><p className="muted">Haz clic en una mesa del plano para ver su estado{canReserve ? ', su historial de reservas y reservarla' : ''}.</p></div> : <>
          <div className="table-detail-head">
            <div><p className="eyebrow">MESA</p><h3>{selected.name}</h3><span className="muted">{selected.seats} puestos</span></div>
            <span className={`table-state ${stateClass(selected) || 'available'}`}>{selected.hasActiveOrder ? 'Pedido activo' : stateLabel(selected)}</span>
          </div>
          {nextReservation && <p className="muted">Próxima reserva: <strong>{new Date(nextReservation.requestedAt).toLocaleString('es')}</strong> · {nextReservation.name}</p>}
          {success && <div className="alert success" role="status">{success}</div>}
          <div className="table-detail-actions">
            {canReserve && <button type="button" className="button primary" disabled={busy || !selected.isActive} onClick={() => openForm(selected)}>Reservar esta mesa</button>}
            {canOccupy && <button type="button" className="button secondary" disabled={busy || selected.hasActiveOrder} onClick={() => void toggleOccupancy(selected)}>{selected.hasActiveOrder ? 'Pedido activo' : selected.isOccupied ? 'Marcar disponible' : 'Marcar ocupada'}</button>}
          </div>
          {canReserve && showForm && <form className="table-reservation-form" onSubmit={event => void submitReservation(event)}>
            <label>Nombre<input value={guestName} maxLength={120} onChange={event => setGuestName(event.target.value)} required autoFocus /></label>
            <label>Teléfono<input type="tel" value={guestPhone} onChange={event => setGuestPhone(event.target.value)} required /></label>
            {emailEnabled && <label>Correo (opcional)<input type="email" autoComplete="off" value={guestEmail} maxLength={254} onChange={event => setGuestEmail(event.target.value)} placeholder="Para enviarle la confirmación" /></label>}
            <label>Fecha y hora<input type="datetime-local" value={reservationAt} min={localDateTimeInput(new Date())} max={localDateTimeInput(new Date(Date.now() + 180 * 24 * 60 * 60_000))} onChange={event => {
              const value = event.target.value
              setReservationAt(value)
              if (!selectedId || !value) return
              void api(`/tables/${selectedId}/reservation-lock`, user.token, {
                method: 'POST',
                body: JSON.stringify({ requestedAt: new Date(value).toISOString() })
              }).catch(reason => {
                onError(reason instanceof Error ? translateError(reason.message) : 'La mesa no está disponible para ese horario.')
                void api(`/tables/${selectedId}/reservation-lock`, user.token, { method: 'DELETE' }).catch(() => {})
                setSelectedId(null)
                setShowForm(false)
              })
            }} required /></label>
            <label>Personas<input type="number" min={1} max={selected.seats} value={partySize} onChange={event => setPartySize(event.target.value)} required /></label>
            <label>Notas (opcional)<textarea value={notes} maxLength={500} rows={2} onChange={event => setNotes(event.target.value)} /></label>
            <p className="muted">La mesa queda bloqueada desde 1 hora antes hasta 1 hora después y la reserva se confirma al instante.</p>
            <div className="table-detail-actions">
              <button type="submit" className="button primary" disabled={busy}>Confirmar reserva</button>
              <button type="button" className="button secondary" disabled={busy} onClick={() => setShowForm(false)}>Cancelar</button>
            </div>
          </form>}
          {canReserve && <>
          <h4>Próximas reservas</h4>
          {historyLoading && history.length === 0 ? <p className="muted">Cargando…</p> : upcoming.length === 0 ? <p className="muted">No hay reservas próximas.</p> : <div className="table-reservation-list">{upcoming.map(item => reservationRow(item, true))}</div>}
          <h4>Historial</h4>
          {past.length === 0 ? <p className="muted">Todavía no hay reservas pasadas ni canceladas.</p> : <div className="table-reservation-list">{past.map(item => reservationRow(item, false))}</div>}
          </>}
        </>}
      </aside>
    </div>
    {cancelTarget && <div className="floor-modal-backdrop">
      <div className="floor-figure-modal" role="dialog" aria-modal="true" aria-labelledby="cancel-reservation-title">
        <h3 id="cancel-reservation-title">Cancelar reserva</h3>
        <p>¿Cancelar la reserva de <strong>{cancelTarget.name}</strong>? Quedará en el historial como cancelada.</p>
        <div className="floor-figure-modal-actions">
          <button type="button" className="button secondary" disabled={busy} onClick={() => setCancelTarget(null)}>Mantener reserva</button>
          <button type="button" className="button primary" disabled={busy} onClick={() => void confirmCancelReservation()}>{busy ? 'Cancelando…' : 'Sí, cancelar reserva'}</button>
        </div>
      </div>
    </div>}
    {toast && <div className="reservation-toast" role="status" aria-live="polite"><span aria-hidden="true">✓</span>{toast}</div>}
  </section>
}

function FloorPlanPanel({ user, tables: rawTables, onRefresh, onError }: {
  user: User
  tables: DiningTable[]
  onRefresh: () => void
  onError: (message: string) => void
}) {
  const [tableName, setTableName] = useState('')
  const [seats, setSeats] = useState('')
  const [newShape, setNewShape] = useState<'round' | 'square'>('round')
  const [placements, setPlacements] = useState<Record<string, TablePlacement>>({})
  const [floorObjects, setFloorObjects] = useState<FloorShape[]>([])
  const [draftObject, setDraftObject] = useState<FloorShape | null>(null)
  const [pendingFigure, setPendingFigure] = useState<FloorShape | null>(null)
  const [tool, setTool] = useState<'select' | FloorShape['kind']>('select')
  const [selectedTable, setSelectedTable] = useState<string | null>(null)
  const [selectedObject, setSelectedObject] = useState<string | null>(null)
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null)
  const [creatingRoom, setCreatingRoom] = useState(false)
  const [editTableName, setEditTableName] = useState('')
  const [editTableSeats, setEditTableSeats] = useState('2')
  const [editTableShape, setEditTableShape] = useState<'round' | 'square'>('round')
  const [editTableRoomId, setEditTableRoomId] = useState('')
  const [editObjectName, setEditObjectName] = useState('')
  const [editObjectSeats, setEditObjectSeats] = useState('')
  const [editFigureKind, setEditFigureKind] = useState<EditableFigureKind>('circle')
  const [editFigureRoomId, setEditFigureRoomId] = useState('')
  const [busy, setBusy] = useState(false)
  const [success, setSuccess] = useState('')
  const boardRef = useRef<HTMLDivElement>(null)
  const floorPlanLoadStarted = useRef(false)
  const pendingPlanKey = `mesa-floor-plan-pending:${user.restaurantId}`
  const dragRef = useRef<{ target: 'table' | 'object'; id: string; mode: 'move' | 'resize'; clientX: number; clientY: number; x: number; y: number; width: number; height: number } | null>(null)
  const drawRef = useRef<{ kind: FloorShape['kind']; startX: number; startY: number } | null>(null)
  const rooms = floorObjects.filter(item => item.kind === 'room')
  const firstRoomId = rooms[0]?.id
  // Solo cambia cuando cambian los salones (no al mover figuras): el efecto que rehace `placements`
  // depende de `tables` y borraría lo que aún no se ha guardado.
  const roomIdsKey = rooms.map(room => room.id).join('|')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const tables = useMemo(() => withExistingRooms(rawTables, floorObjects), [rawTables, roomIdsKey])
  const activeRoom = rooms.find(room => room.id === activeRoomId) || rooms[0] || null
  const selectedTableData = tables.find(table => table.id === selectedTable) || null
  const visibleTables = tables.filter(table => table.isVisibleInFloorPlan)
  const visibleFloorObjects = floorObjects.filter(item =>
    !item.tableId || visibleTables.some(table => table.id === item.tableId)
  )
  const hiddenTables = tables.filter(table => !table.isVisibleInFloorPlan)
  const selectedObjectData = floorObjects.find(item => item.id === selectedObject) || null
  const editableFigureData = selectedObjectData &&
    (selectedObjectData.kind === 'rectangle' || selectedObjectData.kind === 'circle' || selectedObjectData.kind === 'triangle') &&
    !selectedObjectData.tableId
    ? selectedObjectData
    : null
  const linkedFigureData = selectedObjectData && selectedTableData &&
    selectedObjectData.tableId === selectedTableData.id &&
    (selectedObjectData.kind === 'rectangle' || selectedObjectData.kind === 'circle' || selectedObjectData.kind === 'triangle')
    ? selectedObjectData
    : null
  const floorHeight = Math.max(
    680,
    Math.ceil(Math.max(visibleTables.length, 20) / 5) * 160 + 80,
    ...visibleFloorObjects.map(item => item.y + item.height + 60)
  )

  useEffect(() => {
    if (floorPlanLoadStarted.current) return
    floorPlanLoadStarted.current = true
    void api<{ objects: FloorShape[] }>('/floor-plan', user.token)
      .then(async plan => {
        const pendingPlan = localStorage.getItem(pendingPlanKey)
        const rawObjects = pendingPlan ? JSON.parse(pendingPlan) as FloorShape[] : plan.objects || []
        const objects = withExistingRooms(rawObjects, rawObjects)
        if (pendingPlan) {
          setFloorObjects(objects)
          setActiveRoomId(objects.find(item => item.kind === 'room')?.id || null)
          await api('/floor-plan', user.token, {
            method: 'PUT',
            body: JSON.stringify({ objects })
          })
          localStorage.removeItem(pendingPlanKey)
          return
        }
        const existingRoom = objects.find(item => item.kind === 'room')
        if (existingRoom) {
          setFloorObjects(objects)
          setActiveRoomId(existingRoom.id)
          return
        }
        const defaultRoom: FloorShape = {
          id: crypto.randomUUID(),
          kind: 'room',
          x: 28,
          y: 30,
          width: 1040,
          height: 620,
          label: 'Salón principal',
          roomId: null
        }
        const initialObjects = [...objects, defaultRoom]
        await saveFloorObjects(initialObjects)
        setActiveRoomId(defaultRoom.id)
      })
      .catch(reason => onError(reason instanceof Error ? translateError(reason.message) : 'No se pudo cargar el plano.'))
  }, [user.token, pendingPlanKey])

  useEffect(() => {
    if (rooms.length && !rooms.some(room => room.id === activeRoomId))
      setActiveRoomId(rooms[0].id)
  }, [firstRoomId, activeRoomId])

  useEffect(() => {
    setPlacements(Object.fromEntries(tables.filter(table => table.isVisibleInFloorPlan).map((table, index) => {
      const defaultX = 42 + (index % 5) * 205
      const defaultY = 42 + Math.floor(index / 5) * 160
      return [table.id, {
        x: table.x ?? defaultX,
        y: table.y ?? defaultY,
        shape: table.shape || 'round',
        roomId: table.roomId ?? firstRoomId ?? null
      }]
    })))
  }, [tables, firstRoomId])

  useEffect(() => {
    if (!selectedTableData) return
    setEditTableName(selectedTableData.isActive ? selectedTableData.name : '')
    setEditTableSeats(String(selectedTableData.seats))
    setEditTableShape(placements[selectedTableData.id]?.shape || selectedTableData.shape || 'round')
    setEditTableRoomId(placements[selectedTableData.id]?.roomId || selectedTableData.roomId || firstRoomId || '')
  }, [selectedTableData?.id])

  useEffect(() => {
    setEditObjectName(selectedObjectData?.label || '')
    setEditObjectSeats(selectedObjectData?.seats ? String(selectedObjectData.seats) : '')
    setEditFigureRoomId(selectedObjectData?.roomId || activeRoom?.id || '')
    if (selectedObjectData?.kind === 'rectangle' || selectedObjectData?.kind === 'circle' || selectedObjectData?.kind === 'triangle')
      setEditFigureKind(selectedObjectData.kind)
  }, [selectedObjectData?.id, selectedObjectData?.label, selectedObjectData?.seats, selectedObjectData?.kind, selectedObjectData?.roomId, activeRoom?.id])

  useEffect(() => {
    if (selectedObjectData?.kind === 'room') {
      setCreatingRoom(false)
      setEditObjectName(selectedObjectData.label || '')
    }
  }, [selectedObjectData?.id, selectedObjectData?.label])

  async function saveLayout(next: Record<string, TablePlacement>) {
    const tableBounds = visibleTables.map(table => {
      const linked = floorObjects.find(item => item.tableId === table.id)
      const placement = next[table.id] || placements[table.id] || {
        x: table.x ?? 42,
        y: table.y ?? 42,
        shape: table.shape,
        roomId: table.roomId
      }
      return {
        roomId: linked?.roomId ?? placement.roomId ?? table.roomId ?? firstRoomId ?? null,
        x: linked?.x ?? placement.x,
        y: linked?.y ?? placement.y,
        width: linked?.width ?? (placement.shape === 'round' ? 106 : 120),
        height: linked?.height ?? (placement.shape === 'round' ? 106 : 96)
      }
    })
    if (tableBounds.some((table, index) => tableBounds.slice(index + 1).some(other =>
      table.roomId === other.roomId && boundsOverlap(table, other)
    ))) {
      const restored = Object.fromEntries(visibleTables.map((table, index) => [table.id, {
        x: table.x ?? 42 + (index % 5) * 205,
        y: table.y ?? 42 + Math.floor(index / 5) * 160,
        shape: table.shape,
        roomId: table.roomId ?? firstRoomId ?? null
      }]))
      setPlacements(restored)
      onError('Las mesas y sus puestos no pueden encimarse. Se restauró la última distribución guardada.')
      return
    }
    setBusy(true)
    setSuccess('')
    onError('')
    try {
      await api('/tables/layout', user.token, {
        method: 'PUT',
        body: JSON.stringify({
          tables: visibleTables.map(table => ({ id: table.id, ...next[table.id] }))
        })
      })
      setSuccess('Plano guardado.')
      onRefresh()
    } catch (reason) {
      onError(reason instanceof Error ? translateError(reason.message) : 'No se pudo guardar el plano.')
    } finally {
      setBusy(false)
    }
  }

  async function restoreTable(table: DiningTable) {
    setBusy(true)
    setSuccess('')
    onError('')
    try {
      await api(`/tables/${table.id}/floor-plan`, user.token, {
        method: 'PUT',
        body: JSON.stringify({ roomId: activeRoom?.id ?? null })
      })
      setSuccess(`${table.name} volvió al plano. Sus pedidos e historial se conservaron.`)
      onRefresh()
    } catch (reason) {
      onError(reason instanceof Error ? translateError(reason.message) : 'No se pudo restaurar la mesa.')
    } finally {
      setBusy(false)
    }
  }

  async function saveFloorObjects(next: FloorShape[]): Promise<boolean> {
    setBusy(true)
    setSuccess('')
    onError('')
    setFloorObjects(next)
    let localSaveError = ''
    try {
      localStorage.setItem(pendingPlanKey, JSON.stringify(next))
    } catch (reason) {
      localSaveError = reason instanceof Error ? ` No se pudo guardar una copia local: ${reason.message}` : ' No se pudo guardar una copia local.'
    }
    try {
      await api('/floor-plan', user.token, {
        method: 'PUT',
        body: JSON.stringify({ objects: next })
      })
      localStorage.removeItem(pendingPlanKey)
      setSuccess('Plano guardado.')
      return true
    } catch (reason) {
      const message = reason instanceof Error ? translateError(reason.message) : 'No se pudo guardar el plano.'
      onError(`${message}${localSaveError}`)
      return false
    } finally {
      setBusy(false)
    }
  }

  function overlapsOtherTables(candidate: FloorShape) {
    const roomId = candidate.roomId ?? rooms[0]?.id ?? null
    const isInRoom = (item: FloorShape | DiningTable) => (item.roomId ?? rooms[0]?.id ?? null) === roomId
    const linkedFigures = visibleFloorObjects.filter(item =>
      item.id !== candidate.id && item.tableId && isInRoom(item) && boundsOverlap(candidate, item)
    )
    if (linkedFigures.length) return true
    return visibleTables.some(table => {
      if (!isInRoom(table) || visibleFloorObjects.some(item => item.tableId === table.id)) return false
      const position = placements[table.id] || { x: table.x ?? 42, y: table.y ?? 42, shape: table.shape, roomId: table.roomId }
      return boundsOverlap(candidate, {
        x: position.x,
        y: position.y,
        width: position.shape === 'round' ? 106 : 120,
        height: position.shape === 'round' ? 106 : 96
      })
    })
  }

  function startDragging(event: React.PointerEvent<HTMLButtonElement>, table: DiningTable) {
    event.stopPropagation()
    if (tool !== 'select' || !boardRef.current || busy) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    const position = placements[table.id] || { x: table.x ?? 42, y: table.y ?? 42, shape: table.shape, roomId: table.roomId }
    dragRef.current = {
      target: 'table',
      id: table.id,
      mode: 'move',
      clientX: event.clientX,
      clientY: event.clientY,
      x: position.x,
      y: position.y,
      width: 120,
      height: 120
    }
    setSelectedTable(table.id)
    setSelectedObject(null)
  }

  function dragTable(event: React.PointerEvent<HTMLElement>) {
    const drag = dragRef.current
    const board = boardRef.current
    if (!drag || !board) return
    const scale = 1100 / board.getBoundingClientRect().width
    const deltaX = (event.clientX - drag.clientX) * scale
    const deltaY = (event.clientY - drag.clientY) * scale
    if (drag.target === 'table') {
      setPlacements(current => ({
        ...current,
        [drag.id]: {
          ...current[drag.id],
          x: Math.max(0, Math.min(980, Math.round(drag.x + deltaX))),
          y: Math.max(0, Math.min(floorHeight - 120, Math.round(drag.y + deltaY)))
        }
      }))
    } else {
      setFloorObjects(current => current.map(item => item.id !== drag.id ? item : drag.mode === 'move'
        ? {
          ...item,
          x: Math.max(0, Math.min(1080, Math.round(drag.x + deltaX))),
          y: Math.max(0, Math.min(10000 - item.height, Math.round(drag.y + deltaY)))
        }
        : {
          ...item,
          width: Math.max(12, Math.min(1100 - item.x, Math.round(drag.width + deltaX))),
          height: Math.max(12, Math.min(10000 - item.y, Math.round(drag.height + deltaY)))
        }))
    }
  }

  function startObjectInteraction(event: React.PointerEvent<HTMLElement>, item: FloorShape, mode: 'move' | 'resize') {
    event.stopPropagation()
    if (tool !== 'select' || busy || !boardRef.current) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      target: 'object',
      id: item.id,
      mode,
      clientX: event.clientX,
      clientY: event.clientY,
      x: item.x,
      y: item.y,
      width: item.width,
      height: item.height
    }
    setSelectedObject(item.id)
    setSelectedTable(null)
  }

  function startDrawing(event: React.PointerEvent<HTMLDivElement>) {
    if (tool === 'select' || busy || !boardRef.current) {
      if (event.target === event.currentTarget && tool === 'select') {
        setSelectedObject(null)
        setSelectedTable(null)
      }
      return
    }
    event.preventDefault()
    const bounds = boardRef.current.getBoundingClientRect()
    const scale = 1100 / bounds.width
    const startX = Math.max(0, Math.min(1080, Math.round((event.clientX - bounds.left) * scale)))
    const startY = Math.max(0, Math.round((event.clientY - bounds.top) * scale))
    drawRef.current = { kind: tool, startX, startY }
    event.currentTarget.setPointerCapture(event.pointerId)
    setSelectedTable(null)
    setSelectedObject(null)
    setDraftObject({
      id: 'draft',
      kind: tool,
      x: startX,
      y: startY,
      width: 12,
      height: 12,
      label: tool === 'room' ? `Salón ${rooms.length + 1}` : tool === 'wall' ? 'MURO' : null,
      roomId: tool === 'room' ? null : activeRoom?.id ?? null
    })
  }

  function drawShape(event: React.PointerEvent<HTMLDivElement>) {
    const draw = drawRef.current
    const board = boardRef.current
    if (!draw || !board) return
    const bounds = board.getBoundingClientRect()
    const scale = 1100 / bounds.width
    const currentX = Math.max(0, Math.min(1080, Math.round((event.clientX - bounds.left) * scale)))
    const currentY = Math.max(0, Math.min(9999, Math.round((event.clientY - bounds.top) * scale)))
    const x = Math.min(draw.startX, currentX)
    const y = Math.min(draw.startY, currentY)
    setDraftObject({
      id: 'draft',
      kind: draw.kind,
      x,
      y,
      width: Math.max(12, Math.min(1100 - x, Math.abs(currentX - draw.startX))),
      height: Math.max(12, Math.min(10000 - y, Math.abs(currentY - draw.startY))),
      label: draw.kind === 'room' ? `Salón ${rooms.length + 1}` : draw.kind === 'wall' ? 'MURO' : null,
      roomId: draw.kind === 'room' ? null : activeRoom?.id ?? null
    })
  }

  async function finishDrawing() {
    const draft = draftObject
    if (!drawRef.current || !draft) return
    drawRef.current = null
    setDraftObject(null)
    const item = { ...draft, id: crypto.randomUUID() }
    const next = [...floorObjects, item]
    if (item.kind === 'room') setActiveRoomId(item.id)
    setSelectedObject(item.id)
    setTool('select')
    if (await saveFloorObjects(next) &&
      (item.kind === 'circle' || item.kind === 'rectangle' || item.kind === 'triangle')) {
      setEditObjectName('')
      setEditObjectSeats('2')
      setEditFigureKind(item.kind)
      setEditFigureRoomId(item.roomId || activeRoom?.id || '')
      setPendingFigure(item)
    }
  }

  function stopDragging() {
    const drag = dragRef.current
    if (!drag) return
    dragRef.current = null
    if (drag.target === 'table') void saveLayout(placements)
    else {
      const item = floorObjects.find(object => object.id === drag.id)
      if (item?.tableId && overlapsOtherTables(item)) {
        setFloorObjects(current => current.map(object => object.id === drag.id
          ? { ...object, x: drag.x, y: drag.y, width: drag.width, height: drag.height }
          : object))
        onError('Esta mesa se encimaría con otra. Se restauró su posición anterior.')
        return
      }
      void saveFloorObjects(floorObjects)
    }
  }

  function arrangeTables() {
    const roomTables = visibleTables.filter(table =>
      (table.roomId ?? rooms[0]?.id) === activeRoom?.id &&
      !floorObjects.some(item => item.tableId === table.id)
    )
    const next = { ...placements }
    const occupied = visibleFloorObjects.filter(item =>
      item.tableId && (item.roomId ?? rooms[0]?.id) === activeRoom?.id
    ).map(item => ({ x: item.x, y: item.y, width: item.width, height: item.height }))
    const slots = Array.from({ length: 200 }, (_, index) => ({
      x: 42 + index % 5 * 205,
      y: 42 + Math.floor(index / 5) * 160
    }))
    for (const table of roomTables) {
      const shape = placements[table.id]?.shape || table.shape || 'round'
      const width = shape === 'round' ? 106 : 120
      const height = shape === 'round' ? 106 : 96
      const position = slots.find(slot => !occupied.some(other => boundsOverlap({
        ...slot, width, height
      }, other)))
      if (!position) {
        onError('No queda espacio para acomodar todas las mesas sin encimarlas.')
        return
      }
      const placed = {
        ...position,
        shape: placements[table.id]?.shape || table.shape || 'round',
        roomId: activeRoom?.id ?? null
      }
      next[table.id] = placed
      occupied.push({ ...position, width, height })
    }
    setPlacements(next)
    void saveLayout(next)
  }

  async function saveTableEdits(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedTableData) return
    if (linkedFigureData && !canFitChairs(editFigureKind, Number(editTableSeats), linkedFigureData.width, linkedFigureData.height)) {
      onError('Aumenta el tamaño de la figura para distribuir los puestos sin encimarlos.')
      return
    }
    setBusy(true)
    setSuccess('')
    onError('')
    try {
      await api(`/tables/${selectedTableData.id}`, user.token, {
        method: 'PUT',
        body: JSON.stringify({
          name: editTableName.trim(),
          seats: Number(editTableSeats),
          shape: linkedFigureData ? (editFigureKind === 'circle' ? 'round' : 'square') : editTableShape,
          roomId: editTableRoomId || null
        })
      })
      if (linkedFigureData) {
        const nextObjects = floorObjects.map(item => item.id === linkedFigureData.id
          ? {
            ...item,
            kind: editFigureKind,
            label: editTableName.trim(),
            seats: Number(editTableSeats),
            roomId: editTableRoomId || null
          }
          : item)
        if (!await saveFloorObjects(nextObjects)) {
          onError('La mesa se actualizó, pero no se pudo guardar la forma en el plano.')
          return
        }
      }
      const next = {
        ...placements,
        [selectedTableData.id]: {
          ...placements[selectedTableData.id],
          shape: linkedFigureData ? (editFigureKind === 'circle' ? 'round' : 'square') : editTableShape,
          roomId: editTableRoomId || null
        }
      }
      setPlacements(next)
      if (editTableRoomId) setActiveRoomId(editTableRoomId)
      setSuccess('Mesa actualizada.')
      onRefresh()
    } catch (reason) {
      onError(reason instanceof Error ? translateError(reason.message) : 'No se pudo actualizar la mesa.')
    } finally {
      setBusy(false)
    }
  }

  async function saveRoom(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editObjectName.trim()) return
    if (!creatingRoom && selectedObjectData?.kind === 'room') {
      await saveSelectedObject(event)
      return
    }
    const room: FloorShape = {
      id: crypto.randomUUID(),
      kind: 'room',
      x: 28,
      y: 30,
      width: 1040,
      height: 620,
      label: editObjectName.trim(),
      roomId: null
    }
    if (await saveFloorObjects([...floorObjects, room])) {
      setActiveRoomId(room.id)
      setSelectedObject(room.id)
      setCreatingRoom(false)
      setSuccess('Salón creado.')
    }
  }

  async function saveSelectedObject(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (selectedObjectData?.kind !== 'room') return
    const next = floorObjects.map(item => item.id === selectedObject
      ? { ...item, label: editObjectName.trim() }
      : item)
    if (await saveFloorObjects(next))
      setSuccess('Nombre del salón guardado.')
  }

  async function convertSelectedFigureToTable() {
    if (!editableFigureData || visibleTables.length >= 200) return
    if (!editObjectSeats || Number(editObjectSeats) < 1 || Number(editObjectSeats) > 100) {
      onError('Escribe una capacidad entre 1 y 100 personas.')
      return
    }
    if (!canFitChairs(editFigureKind, Number(editObjectSeats), editableFigureData.width, editableFigureData.height)) {
      onError('Aumenta el tamaño de la figura para distribuir los puestos sin encimarlos.')
      return
    }
    const updatedFigure = floorObjects.map(item => item.id === editableFigureData.id
      ? {
        ...item,
        kind: editFigureKind,
        label: editObjectName.trim(),
        seats: Number(editObjectSeats),
        roomId: editFigureRoomId || null
      }
      : item)
    const tableShape = updatedFigure.find(item => item.id === editableFigureData.id)
    if (tableShape && overlapsOtherTables(tableShape)) {
      onError('La mesa se encimaría con otra. Muévela antes de convertirla.')
      return
    }
    if (!await saveFloorObjects(updatedFigure)) return

    setBusy(true)
    setSuccess('')
    onError('')
    try {
      const table = await api<DiningTable>('/floor-plan/tables', user.token, {
        method: 'POST',
        body: JSON.stringify({
          objectId: editableFigureData.id,
          name: editObjectName.trim() || null,
          seats: Number(editObjectSeats),
          roomId: editFigureRoomId || null
        })
      })
      const plan = await api<{ objects: FloorShape[] }>('/floor-plan', user.token)
      setFloorObjects(plan.objects || [])
      setSelectedObject(editableFigureData.id)
      setSelectedTable(table.id)
      if (table.roomId) setActiveRoomId(table.roomId)
      setPendingFigure(null)
      setSuccess(table.isActive ? 'Mesa creada y activa.' : 'Mesa creada como inactiva porque quedó sin nombre.')
      onRefresh()
    } catch (reason) {
      onError(reason instanceof Error ? translateError(reason.message) : 'No se pudo crear la mesa para pedidos.')
    } finally {
      setBusy(false)
    }
  }

  async function cancelPendingFigure() {
    if (!pendingFigure) return
    const next = floorObjects.filter(item => item.id !== pendingFigure.id)
    if (await saveFloorObjects(next)) {
      setPendingFigure(null)
      setSelectedObject(null)
    }
  }

  async function deleteSelectedObject() {
    if (!selectedObject && !selectedTable) return
    const item = floorObjects.find(object => object.id === selectedObject)
    const tableId = selectedTableData?.id ?? item?.tableId
    if (!tableId && !item) return
    if (item?.kind === 'room' && tables.some(table => (table.roomId ?? rooms[0]?.id) === item.id)) {
      onError('Mueve las mesas a otro salón antes de eliminar este salón.')
      return
    }
    if (tableId) {
      setBusy(true)
      setSuccess('')
      onError('')
      try {
        await api(`/tables/${tableId}/floor-plan`, user.token, { method: 'DELETE' })
        const plan = await api<{ objects: FloorShape[] }>('/floor-plan', user.token)
        setFloorObjects(plan.objects || [])
        setSelectedTable(null)
        setSelectedObject(null)
        setSuccess('Mesa quitada del plano. El registro y el historial de pedidos se conservaron.')
        onRefresh()
      } catch (reason) {
        onError(reason instanceof Error ? translateError(reason.message) : 'No se pudo quitar la mesa del plano.')
      } finally {
        setBusy(false)
      }
      return
    }
    const next = floorObjects.filter(object =>
      object.id !== selectedObject && !(item?.kind === 'room' && object.roomId === selectedObject)
    )
    if (item?.kind === 'room')
      setActiveRoomId(rooms.find(room => room.id !== selectedObject)?.id || null)
    setSelectedObject(null)
    void saveFloorObjects(next)
  }

  function chooseTool(nextTool: 'select' | FloorShape['kind']) {
    setTool(nextTool)
    setSelectedTable(null)
    setSelectedObject(null)
  }

  async function addTable(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setSuccess('')
    onError('')
    try {
      await api('/tables', user.token, {
        method: 'POST',
        body: JSON.stringify({ name: tableName, seats: Number(seats), shape: newShape, roomId: activeRoom?.id ?? null })
      })
      setTableName('')
      setSeats('')
      setSuccess('Mesa agregada al plano.')
      onRefresh()
    } catch (reason) {
      onError(reason instanceof Error ? translateError(reason.message) : 'No se pudo agregar la mesa.')
    } finally {
      setBusy(false)
    }
  }

  async function toggleTableOccupancy(table: DiningTable) {
    setBusy(true)
    setSuccess('')
    onError('')
    try {
      await api(`/tables/${table.id}/occupancy`, user.token, {
        method: 'PUT',
        body: JSON.stringify({ isOccupied: !table.isOccupied })
      })
      setSuccess(`${table.name}: ${table.isOccupied ? 'disponible' : 'ocupada'}.`)
      onRefresh()
    } catch (reason) {
      onError(reason instanceof Error ? translateError(reason.message) : 'No se pudo cambiar el estado de la mesa.')
    } finally {
      setBusy(false)
    }
  }

  return <section className="floor-plan-section">
    <div className="section-heading floor-plan-heading">
      <div><p className="eyebrow">DISTRIBUCIÓN DEL RESTAURANTE</p><h2>Plano de mesas</h2><p className="muted">Crea salones, dibuja el espacio y organiza las mesas arrastrándolas.</p></div>
      <button className="button secondary" type="button" onClick={arrangeTables} disabled={busy || !visibleTables.some(table => (table.roomId ?? rooms[0]?.id) === activeRoom?.id)}>Acomodar automáticamente</button>
    </div>
    <div className="floor-room-tabs" role="tablist" aria-label="Salones">
      {rooms.map(room => <button
        key={room.id}
        type="button"
        role="tab"
        aria-selected={activeRoom?.id === room.id}
        className={activeRoom?.id === room.id ? 'active' : ''}
        onClick={() => { setActiveRoomId(room.id); setSelectedTable(null); setSelectedObject(room.id); setCreatingRoom(false) }}
      >{room.label || 'Salón'}</button>)}
      <button className={`floor-add-room ${creatingRoom ? 'active' : ''}`} type="button" onClick={() => { setCreatingRoom(true); setSelectedObject(null); setSelectedTable(null); setEditObjectName('') }} disabled={busy}>＋ Nuevo salón</button>
    </div>
    {hiddenTables.length > 0 && <div className="hidden-table-list">
      <strong>Mesas fuera del plano</strong>
      <p>Estas mesas siguen disponibles en el sistema; restaurarlas no modifica sus pedidos.</p>
      {hiddenTables.map(table => <div key={table.id}>
        <span>{table.name} · {table.seats} puestos{table.hasActiveOrder ? ' · Tiene un pedido activo' : table.isReserved ? ' · Reservada' : table.isOccupied ? ' · Ocupada' : ''}</span>
        <button className="button secondary" type="button" disabled={busy} onClick={() => void restoreTable(table)}>Restaurar al salón</button>
      </div>)}
    </div>}
    {(creatingRoom || selectedObjectData?.kind === 'room') && <form className="floor-room-form" onSubmit={event => void saveRoom(event)}>
      <strong>{creatingRoom ? 'Agregar salón' : selectedObjectData?.kind === 'room' ? 'Editar salón' : 'Salón'}</strong>
      <label>Nombre del salón
        <input value={editObjectName} onChange={event => setEditObjectName(event.target.value)} placeholder="Por ejemplo, Terraza" required maxLength={60} />
      </label>
      <button className="button primary" type="submit" disabled={busy || !editObjectName.trim()}>
        {creatingRoom ? 'Crear salón' : 'Guardar salón'}
      </button>
      {!creatingRoom && selectedObjectData?.kind === 'room' && <button className="button secondary" type="button" onClick={deleteSelectedObject} disabled={busy}>Eliminar salón</button>}
    </form>}
    <form className="floor-add-form" onSubmit={event => {
      if (selectedTableData) void saveTableEdits(event)
      else if (editableFigureData) {
        event.preventDefault()
        void convertSelectedFigureToTable()
      } else void addTable(event)
    }}>
      <strong className="floor-add-heading">{selectedTableData
        ? `Editar mesa: ${selectedTableData.name}`
        : editableFigureData ? `Configurar mesa: ${editableFigureData.label || editableFigureData.kind}`
          : 'Agregar mesa, independiente de las formas dibujadas'}</strong>
      <label>Nombre de la mesa<input
        placeholder={editableFigureData ? 'Escribe un nombre' : 'Por ejemplo, Mesa 1'}
        value={selectedTableData ? editTableName : editableFigureData ? editObjectName : tableName}
        onChange={event => selectedTableData ? setEditTableName(event.target.value) : editableFigureData ? setEditObjectName(event.target.value) : setTableName(event.target.value)}
        required={!editableFigureData}
        maxLength={80}
      /></label>
      <label>Capacidad (personas)<input
        type="number"
        min="1"
        max="100"
        step="1"
        placeholder="¿Cuántas personas?"
        value={selectedTableData ? editTableSeats : editableFigureData ? editObjectSeats : seats}
        onChange={event => selectedTableData ? setEditTableSeats(event.target.value) : editableFigureData ? setEditObjectSeats(event.target.value) : setSeats(event.target.value)}
        required
      /></label>
      <label>Forma<select
        value={editableFigureData || linkedFigureData ? editFigureKind : selectedTableData ? editTableShape : newShape}
        onChange={event => {
          if (editableFigureData || linkedFigureData) setEditFigureKind(event.target.value as EditableFigureKind)
          else if (selectedTableData) setEditTableShape(event.target.value as 'round' | 'square')
          else setNewShape(event.target.value as 'round' | 'square')
        }}
      >
        {editableFigureData || linkedFigureData ? <>
          <option value="circle">Círculo</option>
          <option value="rectangle">Rectángulo</option>
          <option value="triangle">Triángulo</option>
        </> : <>
          <option value="round">Redonda</option>
          <option value="square">Cuadrada</option>
        </>}
      </select></label>
      {selectedTableData && <label>Salón<select value={editTableRoomId} onChange={event => setEditTableRoomId(event.target.value)} required>
        {rooms.map(room => <option key={room.id} value={room.id}>{room.label || 'Salón'}</option>)}
      </select></label>}
      {selectedTableData && <div className="floor-occupancy-control">
        <span><strong>Estado: {selectedTableData.hasActiveOrder ? 'Pedido activo' : selectedTableData.isOccupied ? 'Ocupada' : selectedTableData.isReserved ? 'Reservada' : 'Disponible'}</strong><small>Actualiza el estado cuando los clientes se sienten o se retiren.</small></span>
        <button
          className={`button ${selectedTableData.isOccupied ? 'secondary' : 'primary'}`}
          type="button"
          disabled={busy || selectedTableData.hasActiveOrder}
          onClick={() => void toggleTableOccupancy(selectedTableData)}
        >{selectedTableData.hasActiveOrder ? 'Pedido activo' : selectedTableData.isOccupied ? 'Marcar disponible' : 'Marcar ocupada'}</button>
      </div>}
      {editableFigureData && <label>Salón<select value={editFigureRoomId} onChange={event => setEditFigureRoomId(event.target.value)} required>
        {rooms.map(room => <option key={room.id} value={room.id}>{room.label || 'Salón'}</option>)}
      </select></label>}
      <button className="button primary" disabled={busy || (!selectedTableData && !editableFigureData && visibleTables.length >= 200) || (!editableFigureData && !(selectedTableData ? editTableName : tableName).trim()) || !(selectedTableData ? editTableSeats : editableFigureData ? editObjectSeats : seats) || Number(selectedTableData ? editTableSeats : editableFigureData ? editObjectSeats : seats) < 1 || Number(selectedTableData ? editTableSeats : editableFigureData ? editObjectSeats : seats) > 100}>
        {selectedTableData ? 'Guardar cambios' : editableFigureData ? (editObjectName.trim() ? 'Crear mesa activa' : 'Crear mesa inactiva') : <>Agregar mesa <span>＋</span></>}
      </button>
      {editableFigureData && <span className="floor-figure-status-hint">{editObjectName.trim() ? 'Con nombre, la mesa quedará activa y podrá recibir pedidos.' : 'Sin nombre, se guardará inactiva hasta que la edites y le asignes uno.'}</span>}
      {(selectedTableData || editableFigureData) && <button className="button secondary" type="button" onClick={() => { setSelectedTable(null); setSelectedObject(null) }} disabled={busy}>Cancelar edición</button>}
      {selectedTableData && <button className="button secondary" type="button" onClick={() => void deleteSelectedObject()} disabled={busy}>Quitar del plano</button>}
      {selectedObjectData && selectedObjectData.kind !== 'room' && !selectedObjectData.tableId && <button className="button secondary" type="button" onClick={() => void deleteSelectedObject()} disabled={busy}>Eliminar {selectedObjectData.kind === 'wall' ? 'muro' : 'figura'}</button>}
      {selectedTableData && <span className="floor-figure-status-hint">Quitarla del plano conserva la mesa y todos sus pedidos en la base de datos.</span>}
      {!selectedTableData && !editableFigureData && visibleTables.length >= 200 && <span className="floor-limit">Máximo 200 mesas visibles en el plano.</span>}
    </form>
    <div className="floor-tools" role="toolbar" aria-label="Herramientas del plano">
      {([
        ['select', 'Seleccionar'],
        ['room', 'Dibujar salón'],
        ['wall', 'Muro'],
        ['rectangle', 'Rectángulo'],
        ['circle', 'Círculo'],
        ['triangle', 'Triángulo']
      ] as const).map(([value, label]) => <button
        key={value}
        type="button"
        className={tool === value ? 'active' : ''}
        aria-pressed={tool === value}
        onClick={() => chooseTool(value)}
        disabled={busy}
      >{label}</button>)}
      <span>{tool === 'select' ? 'Selecciona una forma para remarcarla en negro; arrastra para mover.' : 'Haz clic y arrastra en el plano para dibujar.'}</span>
    </div>
    {success && <div className="alert success" role="status">{success}</div>}
    <FitScale className="floor-scroll" width={1100} height={floorHeight} minScale={0.2}>
      <div
        className={`floor-canvas ${tool !== 'select' ? 'drawing' : ''}`}
        ref={boardRef}
        style={{ height: floorHeight }}
        onPointerDown={startDrawing}
        onPointerMove={event => { if (drawRef.current) drawShape(event); else dragTable(event) }}
        onPointerUp={() => { if (drawRef.current) finishDrawing(); else stopDragging() }}
        onPointerCancel={() => { if (drawRef.current) finishDrawing(); else stopDragging() }}
      >
        {activeRoom && <div
          className={`floor-room-frame ${selectedObject === activeRoom.id ? 'selected' : ''}`}
          style={{ left: activeRoom.x, top: activeRoom.y, width: activeRoom.width, height: activeRoom.height }}
          onPointerDown={event => {
            if (tool !== 'select') return
            event.stopPropagation()
            setActiveRoomId(activeRoom.id)
            setSelectedObject(activeRoom.id)
            setSelectedTable(null)
          }}
          aria-label={`Seleccionar ${activeRoom.label || 'salón'}`}
        >
          <span>{activeRoom.label || 'Salón'}</span>
        </div>}
        <div className="floor-door">ENTRADA</div>
        {visibleFloorObjects.filter(item => item.kind !== 'room' && (item.roomId ?? rooms[0]?.id) === activeRoom?.id).map(item => {
          const linkedTable = item.tableId ? tables.find(table => table.id === item.tableId) : null
          return <div
          key={item.id}
          className={`floor-object ${item.kind} ${linkedTable ? `floor-table-object ${linkedTable.isOccupied ? 'occupied' : linkedTable.isReserved ? 'reserved' : ''}` : ''} ${selectedObject === item.id ? 'selected' : ''}`}
          style={{ left: item.x, top: item.y, width: item.width, height: item.height }}
          onPointerDown={event => {
            startObjectInteraction(event, item, 'move')
            if (linkedTable) {
              setSelectedTable(linkedTable.id)
              setSelectedObject(item.id)
            }
          }}
          onPointerMove={dragTable}
          onPointerUp={stopDragging}
          onPointerCancel={stopDragging}
        >
          {linkedTable ? <>
            <span className="floor-table-icon">✳</span>
            <strong>{linkedTable.isActive ? linkedTable.name : 'Sin nombre'}</strong>
            <small>{linkedTable.seats} puestos</small>
            <span className="floor-chair-ring" aria-hidden="true">
              {chairPositions(item.kind, linkedTable.seats, item.width, item.height).map((position, index) => <i key={index} style={position} />)}
            </span>
            <i>{!linkedTable.isActive ? 'Inactiva' : linkedTable.isOccupied ? 'Ocupada' : linkedTable.isReserved ? 'Reservada' : 'Disponible'}</i>
          </> : <span className="floor-object-mark">
            <b aria-hidden="true">✳</b>
            <strong>{item.label || 'Figura'}</strong>
            {item.seats ? <small>{item.seats} puestos</small> : <small>Elemento del salón</small>}
          </span>}
          {selectedObject === item.id && tool === 'select' && <i
            className="floor-resize-handle"
            onPointerDown={event => startObjectInteraction(event, item, 'resize')}
          />}
        </div>})}
        {draftObject && <div
          className={`floor-object ${draftObject.kind} draft`}
          style={{ left: draftObject.x, top: draftObject.y, width: draftObject.width, height: draftObject.height }}
        />}
        {visibleTables.filter(table =>
          !floorObjects.some(item => item.tableId === table.id) &&
          (placements[table.id]?.roomId ?? table.roomId ?? rooms[0]?.id) === activeRoom?.id
        ).map(table => {
          const position = placements[table.id] || { x: table.x ?? 42, y: table.y ?? 42, shape: table.shape, roomId: table.roomId }
          return <button
            type="button"
            key={table.id}
            className={`floor-table ${position.shape} ${table.isOccupied ? 'occupied' : table.isReserved ? 'reserved' : ''} ${!table.isActive ? 'inactive' : ''} ${selectedTable === table.id ? 'selected' : ''}`}
            style={{ left: position.x, top: position.y }}
            onPointerDown={event => startDragging(event, table)}
            onPointerMove={dragTable}
            onPointerUp={stopDragging}
            onPointerCancel={stopDragging}
            onClick={() => { setSelectedTable(table.id); setSelectedObject(null) }}
            aria-label={`${table.name}, ${table.seats} puestos, ${table.isOccupied ? 'ocupada' : 'disponible'}. Arrastra para mover.`}
          >
            <span className="floor-table-icon">✳</span>
            <strong>{table.isActive ? table.name : 'Sin nombre'}</strong>
            <small>{table.seats} puestos</small>
            <span className="floor-chair-ring" aria-hidden="true">
              {chairPositions(position.shape === 'round' ? 'circle' : 'rectangle', table.seats, position.shape === 'round' ? 106 : 120, position.shape === 'round' ? 106 : 96).map((chair, index) => <i key={index} style={chair} />)}
            </span>
            <i>{!table.isActive ? 'Inactiva' : table.isOccupied ? 'Ocupada' : table.isReserved ? 'Reservada' : 'Disponible'}</i>
          </button>
        })}
        {!visibleTables.some(table => (placements[table.id]?.roomId ?? table.roomId ?? rooms[0]?.id) === activeRoom?.id) && <div className="floor-empty">Agrega una mesa a este salón y empieza a organizarlo.</div>}
      </div>
    </FitScale>
    <div className="floor-footer">
      <div className="floor-legend"><span><i className="legend-dot available" /> Disponible</span><span><i className="legend-dot reserved" /> Reservada</span><span><i className="legend-dot occupied" /> Ocupada</span><span>{visibleTables.filter(table => (placements[table.id]?.roomId ?? table.roomId ?? rooms[0]?.id) === activeRoom?.id).length} mesas en este salón</span></div>
    </div>
    {pendingFigure && <div className="floor-modal-backdrop">
      <form
        className="floor-figure-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="floor-figure-modal-title"
        onSubmit={event => {
          event.preventDefault()
          void convertSelectedFigureToTable()
        }}
      >
        <h3 id="floor-figure-modal-title">Configura la nueva mesa</h3>
        <p>La forma que dibujaste se agregará al flujo de mesas y pedidos.</p>
        <label>Nombre (opcional)
          <input
            autoFocus
            value={editObjectName}
            onChange={event => setEditObjectName(event.target.value)}
            placeholder="Déjalo vacío para guardarla inactiva"
            maxLength={80}
          />
        </label>
        <label>Capacidad (personas)
          <input
            type="number"
            min="1"
            max="100"
            step="1"
            value={editObjectSeats}
            onChange={event => setEditObjectSeats(event.target.value)}
            required
          />
        </label>
        <label>Salón
          <select value={editFigureRoomId} onChange={event => setEditFigureRoomId(event.target.value)}>
            {rooms.map(room => <option key={room.id} value={room.id}>{room.label || 'Salón'}</option>)}
          </select>
        </label>
        <div className="floor-figure-modal-actions">
          <button className="button secondary" type="button" onClick={() => void cancelPendingFigure()} disabled={busy}>Cancelar y quitar figura</button>
          <button className="button primary" type="submit" disabled={busy || !editObjectSeats || Number(editObjectSeats) < 1 || Number(editObjectSeats) > 100}>
            {busy ? 'Guardando…' : editObjectName.trim() ? 'Crear mesa activa' : 'Guardar mesa inactiva'}
          </button>
        </div>
      </form>
    </div>}
  </section>
}

// ---- Secciones separadas de la antigua pantalla de Configuración ----
function MenuPanel({ user, categories, onRefresh, onError }: {
  user: User
  categories: Category[]
  onRefresh: () => void
  onError: (message: string) => void
}) {
  const [categoryName, setCategoryName] = useState('')
  const [itemName, setItemName] = useState('')
  const [itemDescription, setItemDescription] = useState('')
  const [itemImageUrl, setItemImageUrl] = useState('')
  const [itemPrice, setItemPrice] = useState('')
  const [itemCategory, setItemCategory] = useState('')
  const [success, setSuccess] = useState('')
  const [busy, setBusy] = useState(false)
  const [editingItem, setEditingItem] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [editImageUrl, setEditImageUrl] = useState('')
  const [editPrice, setEditPrice] = useState('')
  const [editCategory, setEditCategory] = useState('')
  async function submit(event: React.FormEvent<HTMLFormElement>, path: string, body: object, reset: () => void) {
    event.preventDefault()
    setBusy(true)
    onError('')
    setSuccess('')
    try {
      await api(path, user.token, { method: 'POST', body: JSON.stringify(body) })
      reset()
      setSuccess('Se guardó correctamente.')
      onRefresh()
    } catch (reason) {
      onError(reason instanceof Error ? translateError(reason.message) : 'No se pudieron guardar los cambios.')
    } finally {
      setBusy(false)
    }
  }
  async function updateMenuItem(item: MenuItem & { categoryId: string }, changes: MenuItemChanges) {
    setBusy(true)
    onError('')
    try {
      await api(`/menu/items/${item.id}`, user.token, {
        method: 'PUT',
        body: JSON.stringify({
          categoryId: changes.categoryId ?? item.categoryId,
          name: changes.name ?? item.name,
          description: changes.description ?? item.description,
          price: changes.price ?? item.price,
          imageUrl: changes.imageUrl ?? item.imageUrl,
          isAvailable: changes.isAvailable ?? item.isAvailable
        })
      })
      setEditingItem(null)
      onRefresh()
    } catch (reason) {
      onError(reason instanceof Error ? translateError(reason.message) : 'No se pudo actualizar el producto del menú.')
    } finally {
      setBusy(false)
    }
  }
  return <section className="content-section">
    <div className="section-heading"><div><h2>Categorías y productos</h2><p className="muted">Organiza la carta que ven tus clientes.</p></div></div>
    {success && <div className="alert success">{success}</div>}
    <div className="setup-grid menu-grid-two">
      <form className="setup-card" onSubmit={event => void submit(event, '/menu/categories', { name: categoryName }, () => setCategoryName(''))}>
        <h3>Categorías del menú</h3><p className="muted">Organiza el menú antes de agregar platillos.</p>
        <label>Nombre de la categoría<input value={categoryName} onChange={event => setCategoryName(event.target.value)} required /></label>
        <button className="button primary" disabled={busy}>Agregar categoría</button>
        <div className="setup-list">{categories.map(category => <span key={category.id}>{category.name}<small>{category.items.length} productos</small></span>)}</div>
      </form>
      <form className="setup-card" onSubmit={event => void submit(event, '/menu/items', { categoryId: itemCategory, name: itemName, description: itemDescription, price: Number(itemPrice), imageUrl: itemImageUrl || null, isAvailable: true }, () => { setItemName(''); setItemDescription(''); setItemImageUrl(''); setItemPrice('') })}>
        <h3>Productos del menú</h3><p className="muted">Los precios se guardan en la moneda configurada.</p>
        <label>Nombre del producto<input value={itemName} onChange={event => setItemName(event.target.value)} required /></label>
        <label>Descripción<input value={itemDescription} onChange={event => setItemDescription(event.target.value)} maxLength={500} /></label>
        <label>Categoría<select value={itemCategory} onChange={event => setItemCategory(event.target.value)} required><option value="">Elige una categoría</option>{categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
        <label>Precio<input type="number" min="0" max="1000000" step="0.01" value={itemPrice} onChange={event => setItemPrice(event.target.value)} required /></label>
        <label>URL de la imagen<input type="url" value={itemImageUrl} onChange={event => setItemImageUrl(event.target.value)} placeholder="https://…/foto.jpg" /></label>
        {itemImageUrl && <img className="image-preview" src={itemImageUrl} alt="Vista previa de la foto" onLoad={event => { event.currentTarget.style.display = 'block' }} onError={event => { event.currentTarget.style.display = 'none' }} />}
        <button className="button primary" disabled={busy || categories.length === 0}>Agregar producto</button>
        <div className="setup-list item-admin-list">{categories.flatMap(category => category.items.map(item => ({ ...item, categoryId: category.id }))).map(item =>
          <div className="menu-admin-row" key={item.id}>
            {editingItem === item.id ? <>
              <input aria-label="Nombre del producto" value={editName} onChange={event => setEditName(event.target.value)} />
              <input aria-label="Descripción del producto" value={editDescription} onChange={event => setEditDescription(event.target.value)} />
              <input aria-label="Precio del producto" type="number" min="0" step="0.01" value={editPrice} onChange={event => setEditPrice(event.target.value)} />
              <input aria-label="URL de la imagen del producto" type="url" value={editImageUrl} onChange={event => setEditImageUrl(event.target.value)} />
              <select aria-label="Categoría del producto" value={editCategory} onChange={event => setEditCategory(event.target.value)}>{categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select>
              <button type="button" className="text-button" disabled={busy} onClick={() => void updateMenuItem(item, { name: editName, description: editDescription, price: Number(editPrice), imageUrl: editImageUrl || null, categoryId: editCategory })}>Guardar</button>
              <button type="button" className="text-button" onClick={() => setEditingItem(null)}>Cancelar</button>
            </> : <>
              <span>{item.name}<small>{money(item.price)} · {item.isAvailable ? 'Disponible' : 'No disponible'}</small></span>
              <button type="button" className="text-button" disabled={busy} onClick={() => void updateMenuItem(item, { isAvailable: !item.isAvailable })}>{item.isAvailable ? 'Desactivar' : 'Activar'}</button>
              <button type="button" className="text-button" onClick={() => { setEditingItem(item.id); setEditName(item.name); setEditDescription(item.description); setEditImageUrl(item.imageUrl || ''); setEditPrice(String(item.price)); setEditCategory(item.categoryId) }}>Editar</button>
            </>}
          </div>
        )}</div>
      </form>
    </div>
  </section>
}

function ReservationsPanel({ user, reservationsTick, onError }: {
  user: User
  reservationsTick: number
  onError: (message: string) => void
}) {
  const [reservations, setReservations] = useState<CustomerReservation[]>([])
  type ReservationFilter = 'All' | CustomerReservation['status']
  const [reservationFilter, setReservationFilter] = useState<ReservationFilter>('All')
  const [cancelTarget, setCancelTarget] = useState<CustomerReservation | null>(null)
  const [cancelBusy, setCancelBusy] = useState(false)
  const [toast, setToast] = useState('')
  const loadReservations = useCallback(() => api<CustomerReservation[]>('/reservations', user.token)
    .then(setReservations)
    .catch(reason => onError(reason instanceof Error ? translateError(reason.message) : 'No se pudieron cargar las reservas.')), [user.token, onError])
  useEffect(() => { void loadReservations() }, [loadReservations, reservationsTick])
  const filteredReservations = reservationFilter === 'All'
    ? reservations
    : reservations.filter(reservation => reservation.status === reservationFilter)
  const pendingCount = reservations.filter(reservation => reservation.status === 'Pending').length
  const confirmedCount = reservations.filter(reservation => reservation.status === 'Confirmed').length
  const declinedCount = reservations.filter(reservation => reservation.status === 'Declined').length
  const cancelledCount = reservations.filter(reservation => reservation.status === 'Cancelled').length
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 3500)
    return () => window.clearTimeout(timer)
  }, [toast])
  async function updateReservationStatus(reservation: CustomerReservation, status: 'Confirmed' | 'Declined') {
    onError('')
    try {
      await api(`/reservations/${reservation.id}/status`, user.token, {
        method: 'PATCH',
        body: JSON.stringify({ status })
      })
      setReservations(current => current.map(item => item.id === reservation.id ? { ...item, status } : item))
    } catch (reason) {
      onError(reason instanceof Error ? translateError(reason.message) : 'No se pudo actualizar la solicitud de reserva.')
    }
  }
  function requestCancelReservation(reservation: CustomerReservation) {
    setCancelTarget(reservation)
  }

  async function confirmCancelReservation() {
    if (!cancelTarget || cancelBusy) return
    setCancelBusy(true)
    onError('')
    try {
      await api(`/reservations/${cancelTarget.id}/cancel`, user.token, { method: 'POST' })
      setReservations(current => current.map(item => item.id === cancelTarget.id ? { ...item, status: 'Cancelled' } : item))
      setToast('Reserva cancelada.')
      setCancelTarget(null)
    } catch (reason) {
      onError(reason instanceof Error ? translateError(reason.message) : 'No se pudo cancelar la reserva.')
    } finally {
      setCancelBusy(false)
    }
  }
  return (
    <>
    <div className="setup-card reservation-inbox">
      <div className="reservation-dashboard-heading">
        <div><p className="eyebrow">CENTRO DE RESERVAS</p><h3>Agenda de clientes</h3><p className="muted">Consulta solicitudes, identifica el estado y gestiona cada mesa desde un solo lugar.</p></div>
        <div className="reservation-next-note"><span aria-hidden="true">◷</span><div><strong>{reservations.length}</strong><small>reservas registradas</small></div></div>
      </div>
      <div className="reservation-status-summary" aria-label="Resumen de reservas por estado">
        {([
          ['All', 'Todas', reservations.length, 'all'],
          ['Pending', 'Pendientes', pendingCount, 'pending'],
          ['Confirmed', 'Confirmadas', confirmedCount, 'confirmed'],
          ['Declined', 'Rechazadas', declinedCount, 'declined'],
          ['Cancelled', 'Canceladas', cancelledCount, 'cancelled']
        ] as [ReservationFilter, string, number, string][]).map(([status, label, count, tone]) =>
          <button type="button" key={status} className={`reservation-status-summary-card ${tone} ${reservationFilter === status ? 'active' : ''}`} onClick={() => setReservationFilter(status)} aria-pressed={reservationFilter === status}>
            <span className="reservation-status-icon" aria-hidden="true">{tone === 'pending' ? '◷' : tone === 'confirmed' ? '✓' : tone === 'declined' ? '×' : tone === 'cancelled' ? '—' : '≡'}</span>
            <span><strong>{count}</strong><small>{label}</small></span>
          </button>)}
      </div>
      <div className="reservation-filters" role="tablist" aria-label="Filtrar reservas por estado">
        {([
          ['All', 'Todas'],
          ['Pending', 'Pendientes'],
          ['Confirmed', 'Confirmadas'],
          ['Declined', 'Rechazadas'],
          ['Cancelled', 'Canceladas']
        ] as [ReservationFilter, string][]).map(([status, label]) =>
          <button type="button" role="tab" aria-selected={reservationFilter === status} className={reservationFilter === status ? 'active' : ''} onClick={() => setReservationFilter(status)} key={status}>{label}</button>)}
      </div>
      {filteredReservations.length === 0
        ? <p className="muted">Todavía no hay solicitudes de reserva.</p>
        : <div className="reservation-list">{filteredReservations.map(reservation => <article className={`reservation-row ${reservation.status.toLowerCase()}`} key={reservation.id}>
          <span className={`reservation-date-marker ${reservation.status.toLowerCase()}`} aria-hidden="true" />
          <div className="reservation-main-info">
            <div className="reservation-client-line"><strong>{reservation.name}</strong><span className={`reservation-status ${reservation.status.toLowerCase()}`}>{reservationStatusLabels[reservation.status]}</span></div>
            <div className="reservation-details">
              <span><b aria-hidden="true">◷</b> {new Date(reservation.requestedAt).toLocaleString('es', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
              <span><b aria-hidden="true">♙</b> {reservation.partySize} {reservation.partySize === 1 ? 'persona' : 'personas'}</span>
              <span><b aria-hidden="true">⌂</b> {reservation.tableName || 'Mesa por asignar'}</span>
            </div>
            <div className="reservation-contact">{reservation.phone}{reservation.contactEmail ? ` · ${reservation.contactEmail}` : ''}</div>
            {reservation.notes && <p className="reservation-note"><span>Nota</span>{reservation.notes}</p>}
          </div>
          <div className="reservation-actions">
            {reservation.status === 'Pending' && <><button type="button" className="button primary" onClick={() => void updateReservationStatus(reservation, 'Confirmed')}>Confirmar</button><button type="button" className="button secondary" onClick={() => void updateReservationStatus(reservation, 'Declined')}>Rechazar</button></>}
            {reservation.status === 'Confirmed' && new Date(reservation.requestedAt).getTime() >= Date.now() && <button type="button" className="button secondary" onClick={() => requestCancelReservation(reservation)}>Cancelar</button>}
          </div>
        </article>)}</div>}
    </div>
    {cancelTarget && <div className="floor-modal-backdrop">
      <div className="floor-figure-modal" role="dialog" aria-modal="true" aria-labelledby="cancel-reservation-list-title">
        <h3 id="cancel-reservation-list-title">Cancelar reserva</h3>
        <p>¿Cancelar la reserva de <strong>{cancelTarget.name}</strong>? Quedará en el historial como cancelada.</p>
        <div className="floor-figure-modal-actions">
          <button type="button" className="button secondary" disabled={cancelBusy} onClick={() => setCancelTarget(null)}>Mantener reserva</button>
          <button type="button" className="button primary" disabled={cancelBusy} onClick={() => void confirmCancelReservation()}>{cancelBusy ? 'Cancelando…' : 'Sí, cancelar reserva'}</button>
        </div>
      </div>
    </div>}
    {toast && <div className="reservation-toast" role="status" aria-live="polite"><span aria-hidden="true">✓</span>{toast}</div>}
    </>
  )
}

function SetupPanel({ user, onError, onPreview }: {
  user: User
  onError: (message: string) => void
  onPreview: (session: User) => void
}) {
  const [tab, setTab] = useState<'restaurant' | 'team' | 'roles'>('restaurant')
  const [success, setSuccess] = useState('')
  const [busy, setBusy] = useState(false)
  const [directoryListed, setDirectoryListed] = useState(false)
  const [directoryBusy, setDirectoryBusy] = useState(false)
  const [restaurantAddress, setRestaurantAddress] = useState('')
  const [restaurantCoordinates, setRestaurantCoordinates] = useState<Coordinates | null>(null)
  const [staff, setStaff] = useState<StaffMember[]>([])
  const [roles, setRoles] = useState<RoleRecord[]>([])
  const [activity, setActivity] = useState<{ id: string; username: string; action: string; entity: string; createdAt: string }[]>([])
  const [staffName, setStaffName] = useState('')
  const [staffPassword, setStaffPassword] = useState('')
  const [staffRoleId, setStaffRoleId] = useState('')
  const [resetFor, setResetFor] = useState<string | null>(null)
  const [resetPassword, setResetPassword] = useState('')
  const publicMenuUrl = new URL(window.location.pathname, window.location.origin)
  publicMenuUrl.searchParams.set('menu', user.restaurantId)
  const loadRoles = useCallback(async () => {
    const list = await api<RoleRecord[]>('/roles', user.token)
    setRoles(list)
    setStaffRoleId(current => current && list.some(role => role.id === current && role.systemKey !== 'Administrator')
      ? current
      : list.find(role => role.systemKey === 'Cashier')?.id || list.find(role => role.systemKey !== 'Administrator')?.id || '')
  }, [user.token])
  useEffect(() => {
    void Promise.all([
      api<typeof staff>('/users', user.token),
      api<typeof activity>('/activity?limit=20', user.token),
      api<{ isListed: boolean }>('/restaurant/directory', user.token),
      api<{ name: string; address: string; latitude: number | null; longitude: number | null }>('/restaurant/profile', user.token),
      loadRoles()
    ]).then(([users, events, directory, profile]) => {
      setStaff(users)
      setActivity(events)
      setDirectoryListed(directory.isListed)
      setRestaurantAddress(profile.address)
      setRestaurantCoordinates(profile.latitude != null && profile.longitude != null
        ? { latitude: profile.latitude, longitude: profile.longitude }
        : null)
    })
      .catch(reason => onError(reason instanceof Error ? translateError(reason.message) : 'No se pudieron cargar los usuarios ni el registro de actividad.'))
  }, [user.token, onError, loadRoles])
  async function setMemberActive(member: StaffMember, isActive: boolean) {
    if (!isActive && !window.confirm(`¿Desactivar a ${member.username}? No podrá iniciar sesión y perderá el acceso al instante. Puedes reactivarla cuando quieras.`)) return
    onError('')
    setSuccess('')
    try {
      await api(`/users/${member.id}/active`, user.token, { method: 'PUT', body: JSON.stringify({ isActive }) })
      const [users, events] = await Promise.all([api<StaffMember[]>('/users', user.token), api<typeof activity>('/activity?limit=20', user.token)])
      setStaff(users)
      setActivity(events)
      setSuccess(isActive ? `Se reactivó la cuenta de ${member.username}.` : `Se desactivó la cuenta de ${member.username}.`)
    } catch (reason) {
      onError(reason instanceof Error ? translateError(reason.message) : 'No se pudo actualizar la cuenta.')
    }
  }
  async function submitPasswordReset(event: React.FormEvent<HTMLFormElement>, member: StaffMember) {
    event.preventDefault()
    onError('')
    setSuccess('')
    try {
      await api(`/users/${member.id}/password`, user.token, { method: 'PUT', body: JSON.stringify({ newPassword: resetPassword }) })
      setActivity(await api<typeof activity>('/activity?limit=20', user.token))
      setResetFor(null)
      setResetPassword('')
      setSuccess(`Se restableció la contraseña de ${member.username}. Entrégale la nueva contraseña; ya no sirve la anterior.`)
    } catch (reason) {
      onError(reason instanceof Error ? translateError(reason.message) : 'No se pudo restablecer la contraseña.')
    }
  }
  async function changeMemberRole(member: StaffMember, roleId: string) {
    onError('')
    setSuccess('')
    try {
      await api(`/users/${member.id}/role`, user.token, { method: 'PUT', body: JSON.stringify({ roleId }) })
      const [users, events] = await Promise.all([api<StaffMember[]>('/users', user.token), api<typeof activity>('/activity?limit=20', user.token), loadRoles()])
      setStaff(users)
      setActivity(events)
      setSuccess(`Se cambió el rol de ${member.username}.`)
    } catch (reason) {
      onError(reason instanceof Error ? translateError(reason.message) : 'No se pudo cambiar el rol.')
    }
  }
  async function updateDirectoryVisibility(isListed: boolean) {
    setDirectoryBusy(true)
    onError('')
    try {
      await api('/restaurant/directory', user.token, {
        method: 'PUT',
        body: JSON.stringify({ isListed })
      })
      setDirectoryListed(isListed)
      setSuccess(isListed ? 'Tu restaurante ahora aparece en el directorio público.' : 'Tu restaurante ya no aparece en el directorio público.')
    } catch (reason) {
      onError(reason instanceof Error ? translateError(reason.message) : 'No se pudo actualizar la visibilidad del restaurante.')
    } finally {
      setDirectoryBusy(false)
    }
  }
  async function saveRestaurantProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    onError('')
    setSuccess('')
    try {
      const profile = await api<{ name: string; address: string; latitude: number | null; longitude: number | null }>('/restaurant/profile', user.token, {
        method: 'PUT',
        body: JSON.stringify({
          address: restaurantAddress,
          latitude: restaurantCoordinates?.latitude ?? null,
          longitude: restaurantCoordinates?.longitude ?? null
        })
      })
      setRestaurantAddress(profile.address)
      setRestaurantCoordinates(profile.latitude != null && profile.longitude != null
        ? { latitude: profile.latitude, longitude: profile.longitude }
        : null)
      setSuccess('Se guardó la ubicación del restaurante.')
    } catch (reason) {
      onError(reason instanceof Error ? translateError(reason.message) : 'No se pudo guardar la ubicación.')
    } finally {
      setBusy(false)
    }
  }
  async function submit(event: React.FormEvent<HTMLFormElement>, path: string, body: object, reset: () => void) {
    event.preventDefault()
    setBusy(true)
    onError('')
    setSuccess('')
    try {
      await api(path, user.token, { method: 'POST', body: JSON.stringify(body) })
      setActivity(await api<typeof activity>('/activity?limit=20', user.token))
      if (path === '/users') { setStaff(await api<typeof staff>('/users', user.token)); await loadRoles() }
      reset()
      setSuccess('Se guardó correctamente.')
    } catch (reason) {
      onError(reason instanceof Error ? translateError(reason.message) : 'No se pudieron guardar los cambios.')
    } finally {
      setBusy(false)
    }
  }
  return <section className="content-section">
    <div className="tables-mode-switch" role="tablist" aria-label="Secciones de configuración">
      <button type="button" role="tab" aria-selected={tab === 'restaurant'} className={tab === 'restaurant' ? 'active' : ''} onClick={() => setTab('restaurant')}>Restaurante</button>
      <button type="button" role="tab" aria-selected={tab === 'team'} className={tab === 'team' ? 'active' : ''} onClick={() => setTab('team')}>Equipo</button>
      <button type="button" role="tab" aria-selected={tab === 'roles'} className={tab === 'roles' ? 'active' : ''} onClick={() => setTab('roles')}>Roles y permisos</button>
    </div>
    {success && <div className="alert success">{success}</div>}
    {tab === 'restaurant' && <>
    <div className="setup-card public-menu-share">
      <div><h3>Menú para tus clientes</h3><p className="muted">Comparte este enlace para que consulten los productos disponibles y hagan pedidos para recoger o a domicilio.</p></div>
      <a className="button secondary" href={publicMenuUrl.toString()} target="_blank" rel="noreferrer">Abrir menú público ↗</a>
      <input aria-label="Enlace del menú público" readOnly value={publicMenuUrl.toString()} onFocus={event => event.currentTarget.select()} />
    </div>
    <div className="setup-card directory-visibility">
      <div><h3>Directorio de restaurantes</h3><p className="muted">Activa la publicación para que nuevos clientes encuentren tu restaurante. Tu menú directo sigue accesible con el enlace compartido.</p></div>
      <label><input type="checkbox" checked={directoryListed} disabled={directoryBusy} onChange={event => void updateDirectoryVisibility(event.target.checked)} /> Mostrar mi restaurante en el directorio público</label>
    </div>
    <form className="setup-card restaurant-location" onSubmit={event => void saveRestaurantProfile(event)}>
      <div><h3>Ubicación del restaurante</h3><p className="muted">Marca el punto de origen en el mapa. Los clientes lo verán en el mapa integrado al hacer un pedido a domicilio.</p></div>
      <label>Dirección<textarea value={restaurantAddress} onChange={event => setRestaurantAddress(event.target.value)} maxLength={300} placeholder="Ej. Calle 10 # 20-30, Bogotá" /></label>
      <div className="location-map-field">
        <strong>Punto del restaurante</strong>
        <LocationMap value={restaurantCoordinates} valueKind="restaurant" onChange={setRestaurantCoordinates} />
      </div>
      <button className="button primary" type="submit" disabled={busy}>{busy ? 'Guardando…' : 'Guardar ubicación'}</button>
    </form>
    </>}
    {tab === 'roles' && <RolesPanel user={user} roles={roles} reload={loadRoles} onPreview={onPreview} onError={onError} onSaved={setSuccess} onMembersChanged={async () => setStaff(await api<StaffMember[]>('/users', user.token))} />}
    {tab === 'team' && <>
    <div className="setup-grid menu-grid-two">
      <form className="setup-card" onSubmit={event => void submit(event, '/users', { username: staffName, password: staffPassword, roleId: staffRoleId }, () => { setStaffName(''); setStaffPassword('') })}>
        <h3>Cuentas del personal</h3><p className="muted">Crea un acceso único para cada integrante del equipo.</p>
        <label>Nombre de usuario<input value={staffName} onChange={event => setStaffName(event.target.value)} required maxLength={80} /></label>
        <label>Contraseña temporal<input type="password" value={staffPassword} onChange={event => setStaffPassword(event.target.value)} required minLength={12} maxLength={256} /></label>
        <label>Rol<select value={staffRoleId} onChange={event => setStaffRoleId(event.target.value)} required>{roles.filter(role => role.systemKey !== 'Administrator').map(role => <option key={role.id} value={role.id}>{role.systemKey ? roleLabels[role.systemKey] : role.name}</option>)}</select></label>
        <button className="button primary" disabled={busy}>Crear cuenta</button>
        <div className="setup-list member-list">{staff.map(member => {
          const currentRoleId = member.roleId ?? roles.find(role => role.systemKey === member.role)?.id ?? ''
          const isMe = member.username === user.username
          return <div className={`member-row${member.isActive ? '' : ' inactive'}`} key={member.id}>
            <div className="member-main">
              <strong>{member.username}{!member.isActive && <em className="member-badge">Inactiva</em>}</strong>
              {isMe
                ? <small>{member.role === 'Staff' ? member.roleName : roleLabels[member.role as Role] || member.role} (tú)</small>
                : <select aria-label={`Rol de ${member.username}`} value={currentRoleId} disabled={!member.isActive} onChange={event => void changeMemberRole(member, event.target.value)}>
                    {roles.map(role => <option key={role.id} value={role.id}>{role.systemKey ? roleLabels[role.systemKey] : role.name}</option>)}
                  </select>}
            </div>
            {!isMe && <div className="member-actions">
              <button type="button" className="text-button" onClick={() => { setResetFor(resetFor === member.id ? null : member.id); setResetPassword('') }}>Restablecer contraseña</button>
              <button type="button" className="text-button" onClick={() => void setMemberActive(member, !member.isActive)}>{member.isActive ? 'Desactivar' : 'Reactivar'}</button>
            </div>}
            {resetFor === member.id && <form className="member-reset" onSubmit={event => void submitPasswordReset(event, member)}>
              <input type="password" autoComplete="new-password" value={resetPassword} onChange={event => setResetPassword(event.target.value)} placeholder="Nueva contraseña (mínimo 12 caracteres)" minLength={12} maxLength={256} required autoFocus />
              <button className="button primary" type="submit">Guardar</button>
            </form>}
          </div>
        })}</div>
      </form>
    </div>
    <div className="setup-card activity-card">
      <h3>Actividad reciente</h3><p className="muted">Últimos cambios realizados por tu equipo.</p>
      {activity.map(entry => {
        const action = entry.action.replace(/[._]/g, ' ')
        return <div className="activity-row" key={entry.id}><strong>{entry.username}</strong><span>{activityLabels[action] || action}</span><time>{new Date(entry.createdAt).toLocaleString('es')}</time></div>
      })}
      {activity.length === 0 && <p className="muted">Todavía no hay actividad registrada.</p>}
    </div>
    </>}
  </section>
}


function RolesPanel({ user, roles, reload, onPreview, onError, onSaved, onMembersChanged }: {
  user: User
  roles: RoleRecord[]
  reload: () => Promise<void>
  onPreview: (session: User) => void
  onError: (message: string) => void
  onSaved: (message: string) => void
  onMembersChanged: () => Promise<void>
}) {
  const [selectedId, setSelectedId] = useState<string>('')
  const [name, setName] = useState('')
  const [permissions, setPermissions] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const creating = selectedId === 'new'
  const selected = roles.find(role => role.id === selectedId) || null
  const locked = selected?.systemKey === 'Administrator'
  const selectedPermissions = selected?.permissions.join(',')

  useEffect(() => {
    if (!selectedId && roles.length > 0) setSelectedId(roles.find(role => role.systemKey !== 'Administrator')?.id || roles[0].id)
  }, [roles, selectedId])
  useEffect(() => {
    if (creating) { setName(''); setPermissions([]) }
    else if (selected) { setName(selected.name); setPermissions(selected.permissions) }
  }, [selectedId, selectedPermissions, selected?.name, creating]) // eslint-disable-line react-hooks/exhaustive-deps

  function toggle(key: string, enabled: boolean) {
    setPermissions(current => {
      const next = new Set(current)
      if (enabled) {
        next.add(key)
        const required = PERMISSION_REQUIRES[key]
        if (required) next.add(required)
      } else {
        next.delete(key)
        for (const [dependent, required] of Object.entries(PERMISSION_REQUIRES)) if (required === key) next.delete(dependent)
      }
      return ALL_PERMISSIONS.filter(permission => next.has(permission))
    })
  }
  const dirty = creating || !selected
    ? false
    : permissions.join(',') !== selected.permissions.join(',') || (!selected.systemKey && name.trim() !== selected.name)

  async function run(action: () => Promise<void>, okMessage: string) {
    setBusy(true)
    onError('')
    try {
      await action()
      onSaved(okMessage)
    } catch (reason) {
      onError(reason instanceof Error ? translateError(reason.message) : 'No se pudieron guardar los cambios.')
    } finally {
      setBusy(false)
    }
  }
  const save = () => run(async () => {
    if (creating) {
      const created = await api<{ id: string }>('/roles', user.token, { method: 'POST', body: JSON.stringify({ name, permissions }) })
      await reload()
      setSelectedId(created.id)
    } else if (selected) {
      await api(`/roles/${selected.id}`, user.token, { method: 'PUT', body: JSON.stringify({ name, permissions }) })
      await reload()
    }
  }, creating ? 'Rol creado.' : 'Permisos guardados. Se aplican de inmediato.')
  const remove = () => selected && run(async () => {
    await api(`/roles/${selected.id}`, user.token, { method: 'DELETE' })
    setSelectedId('')
    await reload()
    await onMembersChanged()
  }, 'Rol eliminado.')

  async function previewRole() {
    if (!selected) return
    setBusy(true)
    onError('')
    try {
      onPreview(await api<User>(`/roles/${selected.id}/preview`, user.token, { method: 'POST' }))
    } catch (reason) {
      onError(reason instanceof Error ? translateError(reason.message) : 'No se pudo abrir la vista previa.')
      setBusy(false)
    }
  }
  const title = creating ? 'Nuevo rol' : selected ? (selected.systemKey ? roleLabels[selected.systemKey] : selected.name) : 'Roles'
  return <div className="roles-layout">
    <div className="setup-card roles-list">
      <h3>Roles</h3>
      <p className="muted">Cada integrante del equipo tiene un rol. Elige uno para ver y cambiar lo que puede hacer.</p>
      {roles.map(role => <button type="button" key={role.id} className={`role-item${role.id === selectedId ? ' active' : ''}`} onClick={() => setSelectedId(role.id)}>
        <strong>{role.systemKey ? roleLabels[role.systemKey] : role.name}</strong>
        <small>{role.systemKey ? 'Integrado' : 'Propio'} · {role.members} {role.members === 1 ? 'persona' : 'personas'}</small>
      </button>)}
      <button type="button" className={`role-item new${creating ? ' active' : ''}`} onClick={() => setSelectedId('new')}><strong>+ Crear un rol</strong><small>Por ejemplo Mesero, Host o Barista</small></button>
    </div>
    <form className="setup-card role-editor" onSubmit={event => { event.preventDefault(); void save() }}>
      <div className="role-editor-head"><h3>{title}</h3>{selected && !creating && <span className="role-chip">{selected.members} {selected.members === 1 ? 'persona' : 'personas'}</span>}</div>
      {locked && <p className="muted">El Administrador siempre puede hacerlo todo; así nadie se queda sin acceso a la configuración.</p>}
      {(creating || (selected && !selected.systemKey)) && <label>Nombre del rol<input value={name} onChange={event => setName(event.target.value)} required maxLength={60} placeholder="Ej. Mesero" /></label>}
      {PERMISSION_GROUPS.map(group => <fieldset className="perm-group" key={group.title} disabled={locked || busy}>
        <legend>{group.title}</legend>
        {group.items.map(item => <label className="perm-row" key={item.key}>
          <input type="checkbox" checked={locked || permissions.includes(item.key)} onChange={event => toggle(item.key, event.target.checked)} />
          <span><strong>{item.label}</strong>{item.hint && <small>{item.hint}</small>}</span>
        </label>)}
      </fieldset>)}
      {selected && !creating && !locked && <div className="role-preview">
        <div><strong>Pruébalo</strong><small>Abre la aplicación con los permisos de este rol, sin crear una cuenta. Podrás volver a tu sesión de administrador cuando quieras.</small></div>
        <button type="button" className="button secondary" disabled={busy || dirty} title={dirty ? 'Guarda primero los cambios' : undefined} onClick={() => void previewRole()}>Ver como este rol</button>
      </div>}
      {!locked && <div className="role-actions">
        <button type="submit" className="button primary" disabled={busy || (!creating && !dirty) || (creating && !name.trim())}>{creating ? 'Crear rol' : 'Guardar permisos'}</button>
        {selected && !creating && selected.systemKey && <button type="button" className="button secondary" disabled={busy} onClick={() => setPermissions(DEFAULT_PERMISSIONS[selected.systemKey!])}>Restaurar valores de partida</button>}
        {selected && !creating && !selected.systemKey && <button type="button" className="button secondary danger" disabled={busy || selected.members > 0} title={selected.members > 0 ? 'Cambia primero el rol de sus integrantes' : undefined} onClick={() => void remove()}>Eliminar rol</button>}
      </div>}
    </form>
  </div>
}

function CustomersPanel({ user, onError }: { user: User; onError: (message: string) => void }) {
  const [customers, setCustomers] = useState<Customer[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [history, setHistory] = useState<Order[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    void api<Customer[]>('/customers', user.token)
      .then(records => {
        setCustomers(records)
        setSelectedId(current => current && records.some(customer => customer.id === current) ? current : records[0]?.id || null)
      })
      .catch(reason => onError(reason instanceof Error ? translateError(reason.message) : 'No se pudieron cargar los clientes.'))
      .finally(() => setLoading(false))
  }, [user.token, onError])

  useEffect(() => {
    if (!selectedId) {
      setHistory([])
      return
    }
    void api<Order[]>(`/customers/${selectedId}/orders`, user.token)
      .then(setHistory)
      .catch(reason => onError(reason instanceof Error ? translateError(reason.message) : 'No se pudo cargar el historial del cliente.'))
  }, [selectedId, user.token, onError])

  const selected = customers.find(customer => customer.id === selectedId)
  return <section className="content-section">
    <div className="section-heading"><div><p className="eyebrow">RELACIÓN CON TUS CLIENTES</p><h2>Directorio e historial</h2><p className="muted">Los clientes aparecen cuando hacen un pedido desde el menú público.</p></div></div>
    <div className="customer-layout">
      <div className="customer-list">
        <h3>Clientes <span className="count-badge">{customers.length}</span></h3>
        {loading && <p className="muted">Cargando clientes…</p>}
        {!loading && customers.map(customer => <button
          type="button"
          key={customer.id}
          className={selectedId === customer.id ? 'customer-row selected' : 'customer-row'}
          onClick={() => setSelectedId(customer.id)}
        >
          <strong>{customer.name}</strong>
          <span>{customer.phone}</span>
          <small>{customer.orderCount} pedidos</small>
        </button>)}
        {!loading && customers.length === 0 && <p className="muted">Aún no hay clientes. Comparte el enlace de tu menú público para recibir el primero.</p>}
      </div>
      <div className="customer-history">
        {selected ? <>
          <div className="customer-profile"><div className="avatar">{selected.name.slice(0, 1).toUpperCase()}</div><div><h3>{selected.name}</h3><span>{selected.phone}</span></div></div>
          <p className="muted">Cliente desde {new Date(selected.createdAt).toLocaleDateString('es')} · {selected.orderCount} pedidos</p>
          <h3>Historial de pedidos</h3>
          {history.map(order => <article className="customer-order" key={order.id}>
            <div><strong>Pedido n.º {order.number}</strong><span>{new Date(order.createdAt).toLocaleString('es')}</span></div>
            <div><span>{orderTypeLabels[order.type]} · {statusLabels[order.status]}</span><strong>{money(order.total)}</strong></div>
            <p>{order.items.map(item => `${item.quantity}× ${item.name}`).join(' · ')}</p>
            {order.fulfillmentDetails && <small>Entrega: {order.fulfillmentDetails}</small>}
          </article>)}
          {history.length === 0 && <p className="muted">Este cliente todavía no tiene pedidos registrados.</p>}
        </> : <div className="empty-state">Selecciona un cliente para consultar sus pedidos.</div>}
      </div>
    </div>
  </section>
}

const GUEST_CONTACT_KEY = 'mesa-guest-contact'

function CustomerPortal({ restaurantId }: { restaurantId: string }) {
  const sessionKey = CUSTOMER_SESSION_KEY
  const reservationDraftKey = `mesa-reservation-draft:${restaurantId}`
  const orderDraftKey = `mesa-order-draft:${restaurantId}`
  const [initialOrderDraft] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem(orderDraftKey) || 'null') as {
        items?: { menuItemId: string; quantity: number; notes: string }[]
        orderType?: 'DineIn' | 'Takeaway' | 'Delivery'
        address?: string
        deliveryLatitude?: number | null
        deliveryLongitude?: number | null
      } | null
    } catch {
      return null
    }
  })
  const [initialReservationDraft] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem(reservationDraftKey) || 'null') as {
        dateTime?: string
        partySize?: string
        notes?: string
        tableId?: string | null
      } | null
    } catch {
      return null
    }
  })
  const [menu, setMenu] = useState<PublicMenu | null>(null)
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [cart, setCart] = useState<CartLine[]>([])
  useEffect(() => {
    if (!menu || !initialOrderDraft?.items) return
    const availableItems = menu.categories.flatMap(category => category.items)
    setCart(initialOrderDraft.items.flatMap(draft => {
      const item = availableItems.find(candidate => candidate.id === draft.menuItemId)
      return item ? [{ item, quantity: draft.quantity, notes: draft.notes }] : []
    }))
  }, [menu, initialOrderDraft])
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [orderType, setOrderType] = useState<'DineIn' | 'Takeaway' | 'Delivery' | ''>(initialOrderDraft?.orderType || '')
  const [customerIntent, setCustomerIntent] = useState<'order' | 'reservation'>(() =>
    new URLSearchParams(window.location.search).get('intent') === 'reservation' ? 'reservation' : 'order')
  const [reservationDateTime, setReservationDateTime] = useState(() =>
    initialReservationDraft?.dateTime || localDateTimeInput(new Date(Date.now() + 60 * 60_000)))
  const [reservationPartySize, setReservationPartySize] = useState(initialReservationDraft?.partySize || '2')
  const [reservationNotes, setReservationNotes] = useState(initialReservationDraft?.notes || '')
  const [rememberContact, setRememberContact] = useState(false)
  const [reservationEmail, setReservationEmail] = useState('')
  const emailEnabled = useEmailEnabled()
  const [lastReservation, setLastReservation] = useState<{ name: string; at: string; people: number; table: string | null; notes: string; email: string | null } | null>(null)
  useEffect(() => {
    // Datos de contacto guardados solo en este dispositivo, y solo si el cliente lo aceptó antes.
    try {
      const saved = JSON.parse(localStorage.getItem(GUEST_CONTACT_KEY) || 'null') as { name?: string; phone?: string; email?: string } | null
      if (saved?.name || saved?.phone) {
        setName(saved.name || '')
        setPhone(saved.phone || '')
        setReservationEmail(saved.email || '')
        setRememberContact(true)
      }
    } catch { /* sin almacenamiento disponible */ }
  }, [])
  const [selectedTableId, setSelectedTableId] = useState<string | null>(initialReservationDraft?.tableId || null)
  useEffect(() => {
    try {
      sessionStorage.setItem(reservationDraftKey, JSON.stringify({
        dateTime: reservationDateTime,
        partySize: reservationPartySize,
        notes: reservationNotes,
        tableId: selectedTableId
      }))
    } catch {
      // sin almacenamiento disponible
    }
  }, [reservationDraftKey, reservationDateTime, reservationPartySize, reservationNotes, selectedTableId])
  const [publicFloorPlan, setPublicFloorPlan] = useState<PublicFloorPlan>({ objects: [], tables: [] })
  const [publicFloorPlanLoaded, setPublicFloorPlanLoaded] = useState(false)
  const publicFloorPlanRequest = useRef(0)
  const [reservationRoomId, setReservationRoomId] = useState<string | null>(null)
  const [address, setAddress] = useState(initialOrderDraft?.address || '')
  const [deliveryLocation, setDeliveryLocation] = useState<Coordinates | null>(() =>
    initialOrderDraft?.deliveryLatitude != null && initialOrderDraft.deliveryLongitude != null
      ? { latitude: initialOrderDraft.deliveryLatitude, longitude: initialOrderDraft.deliveryLongitude }
      : null)
  const [deliveryDetectionRequest, setDeliveryDetectionRequest] = useState(0)
  useEffect(() => {
    try {
      if (cart.length === 0 && !orderType && !address) {
        sessionStorage.removeItem(orderDraftKey)
        return
      }
      sessionStorage.setItem(orderDraftKey, JSON.stringify({
        items: cart.map(line => ({ menuItemId: line.item.id, quantity: line.quantity, notes: line.notes })),
        orderType,
        address,
        deliveryLatitude: deliveryLocation?.latitude ?? null,
        deliveryLongitude: deliveryLocation?.longitude ?? null
      }))
    } catch {
      // sin almacenamiento disponible
    }
  }, [orderDraftKey, cart, orderType, address, deliveryLocation])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [reservationToast, setReservationToast] = useState('')
  const [customerSession, setCustomerSession] = useState<CustomerSession | null>(() => {
    try {
      const saved = sessionStorage.getItem(sessionKey)
      const session = saved ? JSON.parse(saved) as CustomerSession : null
      return session?.token && session.accountId ? session : null
    } catch {
      return null
    }
  })
  const [customerOrders, setCustomerOrders] = useState<Order[]>([])
  const [customerReservations, setCustomerReservations] = useState<CustomerReservation[]>([])
  const [reservationsBusy, setReservationsBusy] = useState(false)
  const [ordersBusy, setOrdersBusy] = useState(false)
  const [reservationLockBusy, setReservationLockBusy] = useState(false)
  const orderSubmitting = useRef(false)
  const reservationSubmitting = useRef(false)
  const reservationLockOperation = useRef(false)
  const publicReservationLockOwner = useRef<{ tableId: string; requestedAt: string } | null>(null)

  useEffect(() => {
    if (!reservationToast) return
    const timer = window.setTimeout(() => setReservationToast(''), 4500)
    return () => window.clearTimeout(timer)
  }, [reservationToast])

  useEffect(() => {
    void fetch(`${API_URL}/api/public/${encodeURIComponent(restaurantId)}/menu`)
      .then(async response => {
        if (!response.ok) throw new Error(response.status === 404 ? 'No encontramos este menú. Pídele al restaurante un enlace actualizado.' : 'No se pudo cargar el menú.')
        return response.json() as Promise<PublicMenu>
      })
      .then(data => {
        setMenu(data)
        setSelectedCategory(data.categories[0]?.id || null)
      })
      .catch(reason => setError(reason instanceof Error ? reason.message : 'No se pudo cargar el menú.'))
      .finally(() => setLoading(false))
  }, [restaurantId])

  // Cada minuto: si la hora elegida ya quedó por debajo del mínimo permitido (30 min desde ahora),
  // se mueve a "ahora + 1 h"; además se refresca el plano para no mostrar mesas ocupadas por una hora ya pasada.
  const [planClock, setPlanClock] = useState(0)
  useEffect(() => {
    const timer = window.setInterval(() => {
      setReservationDateTime(current => {
        const selected = new Date(current).getTime()
        return Number.isNaN(selected) || selected < Date.now() + 29 * 60_000
          ? localDateTimeInput(new Date(Date.now() + 60 * 60_000))
          : current
      })
      setPlanClock(value => value + 1)
    }, 60_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!reservationDateTime) return
    const requestedAt = new Date(reservationDateTime)
    if (Number.isNaN(requestedAt.getTime())) return
    const requestId = ++publicFloorPlanRequest.current
    setPublicFloorPlanLoaded(false)
    void fetch(`${API_URL}/api/public/${encodeURIComponent(restaurantId)}/floor-plan?requestedAt=${encodeURIComponent(requestedAt.toISOString())}`, {
      headers: customerSession ? { Authorization: `Bearer ${customerSession.token}` } : undefined
    })
      .then(async response => {
        if (!response.ok) throw new Error('No se pudo cargar el plano de mesas.')
        return response.json() as Promise<PublicFloorPlan>
      })
      .then(plan => {
        if (requestId !== publicFloorPlanRequest.current) return
        const objects = withExistingRooms(plan.objects || [], plan.objects || [])
        setPublicFloorPlan({ ...plan, objects, tables: withExistingRooms(plan.tables || [], objects) })
        const rooms = (plan.objects || []).filter(item => item.kind === 'room')
        setReservationRoomId(current => rooms.some(room => room.id === current) ? current : rooms[0]?.id || null)
      })
      .catch(reason => {
        if (requestId === publicFloorPlanRequest.current)
          setError(reason instanceof Error ? reason.message : 'No se pudo cargar el plano de mesas.')
      })
      .finally(() => {
        if (requestId === publicFloorPlanRequest.current) setPublicFloorPlanLoaded(true)
      })
  }, [restaurantId, reservationDateTime, planClock, customerSession?.token])

  useEffect(() => {
    if (customerIntent !== 'reservation') return
    const connection = new HubConnectionBuilder()
      .withUrl(`${API_URL}/hubs/public-reservations?restaurantId=${encodeURIComponent(restaurantId)}`)
      .withAutomaticReconnect()
      .configureLogging(LogLevel.Warning)
      .build()
    connection.on('TableLockChanged', () => setPlanClock(value => value + 1))
    connection.onreconnected(() => setPlanClock(value => value + 1))
    let disposed = false
    void connection.start().then(() => {
      if (!disposed) setPlanClock(value => value + 1)
    }).catch(reason => {
      if (!disposed)
        setError(reason instanceof Error
          ? `No se pudo actualizar en tiempo real la disponibilidad de mesas: ${translateError(reason.message)}`
          : 'No se pudo actualizar en tiempo real la disponibilidad de mesas.')
    })
    return () => {
      disposed = true
      if (connection.state !== HubConnectionState.Connecting)
        void connection.stop()
    }
  }, [customerIntent, restaurantId])

  const loadCustomerOrders = useCallback(async (token: string) => {
    setOrdersBusy(true)
    try {
      const response = await fetch(`${API_URL}/api/customer/orders`, {
        headers: { Authorization: `Bearer ${token}` }
      })
      if (response.status === 401) {
        sessionStorage.removeItem(sessionKey)
        setCustomerSession(null)
        setCustomerOrders([])
        throw new Error('Tu sesión venció. Inicia sesión nuevamente para consultar tus pedidos.')
      }
      if (!response.ok) throw new Error('No se pudo cargar tu historial de pedidos.')
      setCustomerOrders(await response.json() as Order[])
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se pudo cargar tu historial de pedidos.')
    } finally {
      setOrdersBusy(false)
    }
  }, [restaurantId, sessionKey])

  useEffect(() => {
    if (customerSession) void loadCustomerOrders(customerSession.token)
  }, [customerSession, loadCustomerOrders])
  useEffect(() => {
    if (!customerSession) return
    const timer = window.setInterval(() => void loadCustomerOrders(customerSession.token), 30_000)
    return () => window.clearInterval(timer)
  }, [customerSession, loadCustomerOrders])

  const loadCustomerReservations = useCallback(async (token: string) => {
    setReservationsBusy(true)
    try {
      const response = await fetch(`${API_URL}/api/public/${encodeURIComponent(restaurantId)}/customer/reservations`, {
        headers: {         Authorization: `Bearer ${token}`, }
      })
      if (response.status === 401) {
        sessionStorage.removeItem(sessionKey)
        setCustomerSession(null)
        throw new Error('Tu sesión venció. Inicia sesión nuevamente.')
      }
      if (!response.ok) throw new Error('No se pudieron cargar tus reservas.')
      setCustomerReservations(await response.json() as CustomerReservation[])
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se pudieron cargar tus reservas.')
    } finally {
      setReservationsBusy(false)
    }
  }, [restaurantId, sessionKey])

  useEffect(() => {
    if (customerSession) {
      void loadCustomerReservations(customerSession.token)
      const timer = window.setInterval(() => void loadCustomerReservations(customerSession.token), 15_000)
      return () => window.clearInterval(timer)
    }
  }, [customerSession, loadCustomerReservations])

  useEffect(() => {
    const partySize = Number(reservationPartySize)
    if (selectedTableId && publicFloorPlanLoaded) {
      const table = publicFloorPlan.tables.find(item => item.id === selectedTableId)
      const reason = !table
        ? 'La mesa ya no está disponible en el plano.'
        : table.isOccupied
          ? 'La mesa está ocupada por pedidos y no se puede reservar en este momento.'
          : table.isReservationLocked
              ? 'Otro cliente está seleccionando esta mesa para un horario que se cruza con el elegido.'
              : table.seats < partySize
                ? 'La mesa no tiene suficientes puestos para todas las personas.'
                : ''
      if (reason) {
        publicReservationLockOwner.current = null
        setSelectedTableId(null)
        setReservationToast(reason)
        if (customerSession)
          void releaseReservationLock(selectedTableId, customerSession.token)
      }
    }
  }, [reservationPartySize, publicFloorPlan.tables, publicFloorPlanLoaded, selectedTableId, customerSession?.token])

  const items = useMemo(() => {
    const available = (menu?.categories || []).flatMap(category => category.items
      .filter(item => item.isAvailable && (!selectedCategory || category.id === selectedCategory)))
    return available.filter(item => !search.trim() || item.name.toLowerCase().includes(search.trim().toLowerCase()))
  }, [menu, search, selectedCategory])
  const total = cart.reduce((sum, line) => sum + toCents(line.item.price) * line.quantity, 0) / 100

  function addToCart(item: MenuItem) {
    setCart(current => {
      const existing = current.find(line => line.item.id === item.id)
      return existing
        ? current.map(line => line.item.id === item.id ? { ...line, quantity: Math.min(1000, line.quantity + 1) } : line)
        : [...current, { item, quantity: 1, notes: '' }]
    })
    setMessage('')
  }

  async function submitOrder(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!customerSession) {
      setError('Inicia sesión con tu cuenta de cliente para enviar el pedido.')
      return
    }
    if (orderSubmitting.current || busy || cart.length === 0) return
    if (!orderType) {
      setError('Elige si deseas consumir en mesa, recibir a domicilio o recoger tu pedido.')
      return
    }
    if (orderType === 'Delivery' && !deliveryLocation) {
      setError('Marca el punto de entrega en el mapa para poder enviar el pedido.')
      return
    }
    orderSubmitting.current = true
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const payload = {
        ...(!customerSession ? { name, phone } : {}),
        type: orderType,
        deliveryAddress: orderType === 'Delivery' ? address : null,
        deliveryLatitude: orderType === 'Delivery' ? deliveryLocation?.latitude ?? null : null,
        deliveryLongitude: orderType === 'Delivery' ? deliveryLocation?.longitude ?? null : null,
        items: cart.map(line => ({ menuItemId: line.item.id, quantity: line.quantity, notes: line.notes }))
      }
      const fingerprint = JSON.stringify(payload)
      const pendingKey = `${PENDING_CUSTOMER_ORDER_PREFIX}:${restaurantId}:${customerSession?.accountId || 'guest'}`
      const storedSubmission = sessionStorage.getItem(pendingKey)
      let submissionId: string | null = null
      if (storedSubmission) {
        try {
          const parsed = JSON.parse(storedSubmission) as { fingerprint?: string; id?: string }
          if (parsed.fingerprint === fingerprint && parsed.id && /^[0-9a-f-]{36}$/i.test(parsed.id))
            submissionId = parsed.id
        } catch {
          submissionId = null
        }
      }
      submissionId ||= crypto.randomUUID()
      sessionStorage.setItem(pendingKey, JSON.stringify({ fingerprint, id: submissionId }))
      const response = await fetch(customerSession
        ? `${API_URL}/api/public/${encodeURIComponent(restaurantId)}/customer/orders`
        : `${API_URL}/api/public/${encodeURIComponent(restaurantId)}/orders`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': submissionId,
          ...(customerSession ? { Authorization: `Bearer ${customerSession.token}` } : {})
        },
        body: JSON.stringify(payload)
      })
      const result = await response.json().catch(() => null) as { number?: number; error?: string; title?: string; errors?: Record<string, string[]> } | null
      if (!response.ok)
        throw new Error(response.status === 429
          ? 'Se recibieron muchos pedidos desde esta conexión. Espera un momento e inténtalo de nuevo.'
          : result?.error || result?.title || Object.values(result?.errors || {}).flat().join(' ') || 'No se pudo enviar el pedido.')
      if (!result || typeof result.number !== 'number')
        throw new Error('El pedido pudo enviarse, pero no recibimos su número. Confirma con el restaurante antes de volver a intentarlo.')
      sessionStorage.removeItem(pendingKey)
      setMessage(`¡Gracias! Tu pedido n.º ${result.number} fue enviado al restaurante. El pago se coordina al recogerlo o recibirlo.`)
      setCart([])
      setAddress('')
      setDeliveryLocation(null)
      setOrderType('')
      try {
        sessionStorage.removeItem(orderDraftKey)
      } catch {
        // sin almacenamiento disponible
      }
      setName('')
      setPhone('')
      if (customerSession) await loadCustomerOrders(customerSession.token)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se pudo enviar el pedido.')
    } finally {
      orderSubmitting.current = false
      setBusy(false)
    }
  }

  const availabilityLabel = (() => {
    const date = new Date(reservationDateTime)
    return Number.isNaN(date.getTime()) ? 'la hora elegida' : date.toLocaleString('es', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
  })()
  const lockedReservationTables = publicFloorPlan.tables.filter(table => table.isReservationLocked)
  function reservationLockUrl(tableId: string) {
    return `${API_URL}/api/public/${encodeURIComponent(restaurantId)}/tables/${encodeURIComponent(tableId)}/reservation-lock`
  }
  async function releaseReservationLock(
    tableId: string,
    token: string,
    requestedAt = new Date(reservationDateTime).toISOString(),
    notifyFailure = true
  ): Promise<boolean> {
    try {
      const response = await fetch(`${reservationLockUrl(tableId)}?requestedAt=${encodeURIComponent(requestedAt)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      })
      if (!response.ok) throw new Error('El servidor no pudo liberar la mesa.')
      if (publicReservationLockOwner.current?.tableId === tableId &&
          publicReservationLockOwner.current.requestedAt === requestedAt)
        publicReservationLockOwner.current = null
      return true
    } catch (reason) {
      if (notifyFailure)
        setReservationToast(reason instanceof Error
          ? `No se pudo liberar la mesa: ${translateError(reason.message)}`
          : 'No se pudo liberar la mesa. Comprueba tu conexión e inténtalo de nuevo.')
      return false
    }
  }

  const publicReservationLockTimer = useRef<number | null>(null)
  useEffect(() => {
    if (!selectedTableId || !customerSession) return
    const tableId = selectedTableId
    const token = customerSession.token
    const renew = window.setInterval(() => {
      void fetch(`${reservationLockUrl(tableId)}/renew`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      }).then(response => {
        if (!response.ok) {
          publicReservationLockOwner.current = null
          setSelectedTableId(null)
          setReservationToast('El bloqueo temporal venció. Selecciona de nuevo la mesa para continuar.')
          setPlanClock(value => value + 1)
        }
      }).catch(() => {
        publicReservationLockOwner.current = null
        setSelectedTableId(null)
        setReservationToast('Se perdió la conexión y venció el bloqueo temporal de la mesa.')
      })
    }, 120_000)
    publicReservationLockTimer.current = renew
    return () => {
      window.clearInterval(renew)
      publicReservationLockTimer.current = null
    }
  }, [selectedTableId, customerSession?.token, restaurantId])

  useEffect(() => {
    const token = customerSession?.token
    if (!token) return
    return () => {
      const tableId = publicReservationLockOwner.current
      publicReservationLockOwner.current = null
      if (tableId)
        void fetch(`${reservationLockUrl(tableId.tableId)}?requestedAt=${encodeURIComponent(tableId.requestedAt)}`, {
          method: 'DELETE',
          keepalive: true,
          headers: { Authorization: `Bearer ${token}` }
        }).catch(() => {})
    }
  }, [customerSession?.token, restaurantId])

  useEffect(() => {
    if (!selectedTableId || !customerSession || publicReservationLockOwner.current?.tableId === selectedTableId)
      return
    if (publicFloorPlan.tables.find(table => table.id === selectedTableId)?.isReservedAtTime)
      return
    const tableId = selectedTableId
    const token = customerSession.token
    const requestedAt = new Date(reservationDateTime).toISOString()
    let cancelled = false
    void fetch(reservationLockUrl(tableId), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ requestedAt })
    }).then(async response => {
      const result = await response.json().catch(() => null) as { error?: string } | null
      if (cancelled) {
        if (response.ok) await releaseReservationLock(tableId, token, requestedAt)
        return
      }
      if (!response.ok) {
        await releaseReservationLock(tableId, token, requestedAt)
        setSelectedTableId(null)
        setReservationToast(result?.error || 'La mesa no está disponible para ese horario.')
        setPlanClock(value => value + 1)
        return
      }
      publicReservationLockOwner.current = { tableId, requestedAt }
    }).catch(() => {
      if (!cancelled) {
        void releaseReservationLock(tableId, token, requestedAt)
        setSelectedTableId(null)
        setReservationToast('No se pudo bloquear la mesa para ese horario. Inténtalo de nuevo.')
      }
    })
    return () => { cancelled = true }
  }, [selectedTableId, customerSession?.token, restaurantId, publicFloorPlan.tables])

  async function selectReservationTable(table: PublicTable) {
    if (table.isReservationLocked) {
      setReservationToast('Esta mesa está bloqueada temporalmente porque otro cliente la está seleccionando para un horario cercano al elegido. Se liberará cuando cambie su selección o venza el bloqueo.')
      return
    }
    if (!customerSession) {
      setReservationToast('Inicia sesión con tu cuenta de cliente para elegir una mesa.')
      return
    }
    if (reservationLockOperation.current) return
    reservationLockOperation.current = true
    setReservationLockBusy(true)
    try {
      if (selectedTableId === table.id) {
        if (!await releaseReservationLock(table.id, customerSession.token)) return
        setSelectedTableId(null)
        return
      }
      if (table.isOccupied) {
        setReservationToast('Esta mesa está ocupada por pedidos y no se puede reservar en este momento.')
        return
      }
      if (table.isReservedAtTime) {
        if (selectedTableId && selectedTableId !== table.id &&
            !await releaseReservationLock(selectedTableId, customerSession.token))
          return
        publicReservationLockOwner.current = null
        setSelectedTableId(table.id)
        setReservationToast('La mesa ya tiene una reserva en ese horario. Puedes intentar reservarla; si no está disponible, te avisaremos. También puedes cambiar la hora.')
        return
      }
      if (table.seats < Number(reservationPartySize)) {
        setReservationToast('Esta mesa no tiene suficientes puestos para todas las personas.')
        return
      }
      const requestedAt = new Date(reservationDateTime).toISOString()
      const response = await fetch(reservationLockUrl(table.id), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerSession.token}` },
        body: JSON.stringify({ requestedAt })
      })
      const result = await response.json().catch(() => null) as { error?: string } | null
      if (!response.ok) {
        setReservationToast(result?.error || 'La mesa no está disponible para ese horario. Cambia la hora o elige otra mesa.')
        setPlanClock(value => value + 1)
        return
      }
      if (selectedTableId && selectedTableId !== table.id) {
        if (!await releaseReservationLock(selectedTableId, customerSession.token)) {
          await releaseReservationLock(table.id, customerSession.token, requestedAt)
          return
        }
      }
      publicReservationLockOwner.current = { tableId: table.id, requestedAt }
      setSelectedTableId(table.id)
    } catch (reason) {
      setReservationToast(reason instanceof Error
        ? `No se pudo bloquear la mesa: ${translateError(reason.message)}`
        : 'No se pudo bloquear la mesa. Comprueba tu conexión e inténtalo de nuevo.')
    } finally {
      reservationLockOperation.current = false
      setReservationLockBusy(false)
    }
  }
  function renderReservationTable(table: PublicTable, style: React.CSSProperties, shape: 'round' | 'square') {
    const selected = selectedTableId === table.id
    const tableStatus = table.isOccupied
      ? 'Ocupada'
      : table.isReservedAtTime
        ? 'Reservada en este horario'
        : table.isReservationLocked
          ? 'Bloqueada por otro cliente'
          : table.seats < Number(reservationPartySize)
            ? 'Sin cupo'
            : selected ? 'Seleccionada' : 'Disponible'
    const tableClass = table.isOccupied
      ? 'occupied'
      : table.isReservedAtTime
        ? 'reserved-slot'
        : table.isReservationLocked
          ? 'locked'
          : table.seats < Number(reservationPartySize)
            ? 'capacity'
            : 'available'
    return <button
      type="button"
      key={table.id}
      className={`reservation-table ${shape} ${tableClass} ${selected ? 'selected' : ''}`}
      style={style}
      disabled={reservationLockBusy}
      aria-pressed={selected}
      aria-label={`${table.name}, ${table.seats} puestos, ${tableStatus}`}
      onClick={() => void selectReservationTable(table)}
    >
      <strong>{table.name}</strong>
      <small>{table.seats} puestos</small>
      <i>{tableStatus}</i>
    </button>
  }
  async function changeReservationDateTime(value: string) {
    if (reservationLockOperation.current) return
    const previousTableId = selectedTableId
    const previousRequestedAt = new Date(reservationDateTime).toISOString()
    setReservationDateTime(value)
    if (previousTableId) {
      reservationLockOperation.current = true
      setReservationLockBusy(true)
      setSelectedTableId(null)
      setReservationToast('Cambió el horario. Selecciona una mesa disponible para la nueva hora.')
      try {
        if (customerSession)
          await releaseReservationLock(previousTableId, customerSession.token, previousRequestedAt)
      } finally {
        reservationLockOperation.current = false
        setReservationLockBusy(false)
      }
    }
  }

  async function clearSelectedReservationTable() {
    if (reservationLockOperation.current) return
    reservationLockOperation.current = true
    setReservationLockBusy(true)
    try {
      if (selectedTableId && customerSession &&
          !await releaseReservationLock(selectedTableId, customerSession.token, new Date(reservationDateTime).toISOString()))
        return
      setSelectedTableId(null)
    } finally {
      reservationLockOperation.current = false
      setReservationLockBusy(false)
    }
  }

  async function submitReservation(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!customerSession) {
      setError('Inicia sesión con tu cuenta de cliente para reservar una mesa.')
      return
    }
    if (reservationSubmitting.current) return
    reservationSubmitting.current = true
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const response = await fetch(`${API_URL}/api/public/${encodeURIComponent(restaurantId)}/reservations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(customerSession ? { Authorization: `Bearer ${customerSession.token}` } : {})
        },
        body: JSON.stringify({
          ...(!customerSession ? { name, phone, email: emailEnabled && reservationEmail.trim() ? reservationEmail.trim() : undefined } : {}),
          requestedAt: new Date(reservationDateTime).toISOString(),
          partySize: Number(reservationPartySize),
          notes: reservationNotes,
          tableId: selectedTableId,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
        })
      })
      const result = await response.json().catch(() => null) as { error?: string; title?: string; errors?: Record<string, string[]> } | null
      if (!response.ok) {
        const tableError = result?.errors?.tableId?.[0]
        if (tableError) {
          setReservationToast(tableError)
          if (selectedTableId) {
            publicReservationLockOwner.current = null
            await releaseReservationLock(selectedTableId, customerSession.token)
            setSelectedTableId(null)
          }
          setPlanClock(value => value + 1)
          return
        }
        throw new Error(result?.error || result?.title || Object.values(result?.errors || {}).flat().join(' ') || 'No se pudo enviar la solicitud de reserva.')
      }
      setLastReservation({
        name: (customerSession?.name ?? name).trim(),
        at: reservationDateTime,
        people: Number(reservationPartySize),
        table: publicFloorPlan.tables.find(table => table.id === selectedTableId)?.name ?? null,
        notes: reservationNotes.trim(),
        email: emailEnabled ? (customerSession?.email ?? (reservationEmail.trim() || null)) : null
      })
      if (!customerSession) {
        try {
          if (rememberContact) localStorage.setItem(GUEST_CONTACT_KEY, JSON.stringify({ name: name.trim(), phone, email: reservationEmail.trim() }))
          else localStorage.removeItem(GUEST_CONTACT_KEY)
        } catch { /* sin almacenamiento disponible */ }
      }
      setReservationDateTime(localDateTimeInput(new Date(Date.now() + 60 * 60_000)))
      setReservationPartySize('2')
      setReservationNotes('')
      publicReservationLockOwner.current = null
      setSelectedTableId(null)
      try {
        sessionStorage.removeItem(reservationDraftKey)
      } catch {
        // sin almacenamiento disponible
      }
      if (!customerSession) {
        setName('')
        setPhone('')
        setReservationEmail('')
      } else {
        await loadCustomerReservations(customerSession.token)
      }
      setPlanClock(value => value + 1)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se pudo enviar la solicitud de reserva.')
    } finally {
      reservationSubmitting.current = false
      setBusy(false)
    }
  }

  function signOutCustomer() {
    sessionStorage.removeItem(sessionKey)
    setCustomerSession(null)
    setCustomerOrders([])
    setMessage('Cerraste sesión. Puedes seguir haciendo pedidos como invitado.')
  }

  function goToCustomerLogin() {
    try {
      sessionStorage.setItem(orderDraftKey, JSON.stringify({
        items: cart.map(line => ({ menuItemId: line.item.id, quantity: line.quantity, notes: line.notes })),
        orderType,
        address,
        deliveryLatitude: deliveryLocation?.latitude ?? null,
        deliveryLongitude: deliveryLocation?.longitude ?? null
      }))
      sessionStorage.setItem(reservationDraftKey, JSON.stringify({
        dateTime: reservationDateTime,
        partySize: reservationPartySize,
        notes: reservationNotes,
        tableId: selectedTableId
      }))
    } catch {
      // sin almacenamiento disponible
    }
  }

  async function saveCustomerSearchArea(area: LocationArea) {
    if (!customerSession) return
    const response = await fetch(`${API_URL}/api/customer/location`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerSession.token}`
      },
      body: JSON.stringify(area)
    })
    const result = await response.json().catch(() => null) as {
      city?: string
      department?: string | null
      country?: string
      title?: string
      errors?: Record<string, string[]>
    } | null
    if (!response.ok)
      throw new Error(result?.title || Object.values(result?.errors || {}).flat().join(' ') || 'No se pudo guardar tu ciudad y país.')
    if (!result?.city || !result.country)
      throw new Error('El servidor no devolvió la ciudad y el país guardados.')

    const updatedSession = {
      ...customerSession,
      city: result.city,
      department: result.department ?? null,
      country: result.country
    }
    setCustomerSession(updatedSession)
    try {
      sessionStorage.setItem(sessionKey, JSON.stringify(updatedSession))
    } catch {
      throw new Error('La ubicación quedó guardada, pero el navegador no pudo actualizar la sesión local.')
    }
  }

  return <main className="customer-shell">
    <header className="customer-header">
      <a href={`/?menu=${encodeURIComponent(restaurantId)}`} className="customer-brand"><span className="brand-mark">M</span><span>Mesa Cloud · Cliente</span></a>
      {menu && <div><p className="eyebrow">MENÚ DIGITAL</p><h1>{menu.restaurantName}</h1></div>}
      <div className="customer-account-menu">
        {customerSession
          ? <><a href="/cliente" className="customer-header-note">Mi cuenta · {customerSession.name}</a><button type="button" className="text-button" onClick={signOutCustomer}>Cerrar sesión</button></>
          : <a className="button secondary" href="/cliente">Acceso de cliente</a>}
      </div>
    </header>
    {menu && (menu.address || (menu.latitude != null && menu.longitude != null)) && <details className="customer-restaurant-location">
      <summary>Ubicación del restaurante</summary>
      {menu.address && <p>{menu.address}</p>}
      {menu.latitude != null && menu.longitude != null
        ? <LocationMap value={{ latitude: menu.latitude, longitude: menu.longitude }} valueKind="restaurant" />
        : <small>El restaurante aún no ha marcado su ubicación en el mapa.</small>}
    </details>}
    {error && <div className="alert error" role="alert">{error}</div>}
    {message && <div className="alert success" role="status">{message}</div>}
    {loading ? <div className="empty-state">Cargando menú…</div> : menu && <>
      <div className="customer-intent-switch" role="group" aria-label="Elige qué necesitas">
        <button type="button" className={customerIntent === 'order' ? 'customer-intent-option selected' : 'customer-intent-option'} onClick={() => {
          if (selectedTableId) void clearSelectedReservationTable()
          setCustomerIntent('order')
        }}>
          <span aria-hidden="true">🛍️</span><span><strong>Hacer un pedido</strong><small>Para comer aquí, recoger o domicilio</small></span>
        </button>
        <button type="button" className={customerIntent === 'reservation' ? 'customer-intent-option selected' : 'customer-intent-option'} onClick={() => setCustomerIntent('reservation')}>
          <span aria-hidden="true">📅</span><span><strong>Reservar una mesa</strong><small>Elige fecha y mesa; la reserva queda confirmada</small></span>
        </button>
      </div>
      <div className={`customer-menu-layout${customerIntent === 'order' && orderType === 'Delivery' ? ' customer-menu-delivery-layout' : ''}`}>
      {customerIntent === 'reservation' ? <section className="customer-menu-panel reservation-floor-panel">
        <div className="section-heading">
          <div><p className="eyebrow">ELIGE TU UBICACIÓN</p><h2>Plano de mesas</h2></div>
        </div>
        <div className="availability-note" role="status">
          <span aria-hidden="true">🕒</span>
          <p>Disponibilidad para <strong>{availabilityLabel}</strong>.<span className="note-extra"> Una mesa ocupada o reservada lo está solo a esa hora.</span></p>
          <button type="button" className="text-button" onClick={() => { const input = document.getElementById('reservation-datetime') as HTMLInputElement | null; input?.scrollIntoView({ behavior: 'smooth', block: 'center' }); input?.focus() }}>Cambiar fecha</button>
        </div>
        {lockedReservationTables.length > 0 && <div className="reservation-lock-notice" role="status">
          <span aria-hidden="true">🔒</span>
          <p>
            <strong>{lockedReservationTables.length === 1 ? `${lockedReservationTables[0].name} está bloqueada temporalmente.` : `${lockedReservationTables.length} mesas están bloqueadas temporalmente.`}</strong>{' '}
            {lockedReservationTables.length === 1
              ? 'Otro cliente está seleccionando esta mesa para este horario. Se liberará cuando cambie su selección o venza el bloqueo.'
              : 'Otros clientes están seleccionando esas mesas para este horario. Se liberarán cuando cambien su selección o venza el bloqueo.'}
          </p>
        </div>}
        {publicFloorPlan.objects.some(item => item.kind === 'room') && <div className="reservation-room-tabs" role="tablist" aria-label="Salones">
          {publicFloorPlan.objects.filter(item => item.kind === 'room').map(room =>
            <button type="button" role="tab" aria-selected={reservationRoomId === room.id} className={reservationRoomId === room.id ? 'active' : ''} key={room.id} onClick={() => setReservationRoomId(room.id)}>
              {room.label || 'Salón'}
            </button>)}
        </div>}
        {publicFloorPlan.tables.length > 0 ? <FitScale className="reservation-floor-scroll" width={720} height={520} minScale={0.2}>
          <div className="reservation-floor-canvas">
            <span className="floor-label">MAPA DEL RESTAURANTE</span>
            {publicFloorPlan.objects.filter(item =>
              item.kind !== 'room' &&
              (item.roomId || publicFloorPlan.objects.find(room => room.kind === 'room')?.id) === reservationRoomId
            ).map(item => {
              const linked = item.tableId ? publicFloorPlan.tables.find(table => table.id === item.tableId) : undefined
              if (!linked) return <div
                key={item.id}
                className={`reservation-floor-object ${item.kind}`}
                style={{ left: item.x, top: item.y, width: item.width, height: item.height }}
                aria-hidden="true"
              >{item.label && <span>{item.label}</span>}</div>
              return renderReservationTable(linked, { left: item.x, top: item.y, width: item.width, height: item.height }, item.kind === 'circle' ? 'round' : 'square')
            })}
            {publicFloorPlan.tables.filter(table =>
              !publicFloorPlan.objects.some(item => item.tableId === table.id) &&
              (table.roomId || publicFloorPlan.objects.find(room => room.kind === 'room')?.id) === reservationRoomId
            ).map(table => renderReservationTable(table, { left: table.x ?? 42, top: table.y ?? 42 }, table.shape))}
          </div>
        </FitScale> : <div className="empty-state">No hay mesas visibles en el plano.</div>}
        <div className="floor-legend reservation-floor-legend">
          <span><i className="legend-dot" />Disponible</span>
          <span><i className="legend-dot occupied" />Ocupada</span>
          <span><i className="legend-dot reserved-slot" />Reservada en este horario</span>
          <span><i className="legend-dot locked" />Otro cliente la está seleccionando</span>
          <span><i className="legend-dot capacity" />Capacidad insuficiente</span>
        </div>
      </section> : <section className="customer-menu-panel">
        <div className="section-heading">
          <div><p className="eyebrow">PARA TI</p><h2>Explora nuestro menú</h2></div>
          <input aria-label="Buscar productos" placeholder="Buscar productos" value={search} onChange={event => setSearch(event.target.value)} />
        </div>
        <div className="category-row">
          <button type="button" className={!selectedCategory ? 'chip selected' : 'chip'} onClick={() => setSelectedCategory(null)}>Todos</button>
          {menu.categories.map(category => <button type="button" key={category.id} className={selectedCategory === category.id ? 'chip selected' : 'chip'} onClick={() => setSelectedCategory(category.id)}>{category.name}</button>)}
        </div>
        <div className="menu-grid">
          {items.map(item => <article className="customer-menu-card" key={item.id}>
            <span className="item-emoji"><DishImage url={item.imageUrl} name={item.name} /></span>
            <strong>{item.name}</strong>
            <p>{item.description || 'Preparado al momento.'}</p>
            <div><b>{money(item.price)}</b><button type="button" className="button primary" onClick={() => addToCart(item)}>Agregar</button></div>
          </article>)}
          {items.length === 0 && <div className="empty-state">No hay productos disponibles en esta categoría.</div>}
        </div>
      </section>}
      {customerIntent === 'order' ? <form className="customer-cart" onSubmit={event => void submitOrder(event)}>
        <div className="cart-title"><div><p className="eyebrow">TU SELECCIÓN</p><h2>Pedido <span className="count-badge">{cart.reduce((sum, line) => sum + line.quantity, 0)}</span></h2></div><button type="button" className="text-button" onClick={() => setCart([])}>Vaciar</button></div>
        <div className="customer-cart-lines">
          {cart.map(line => <div className="customer-cart-line" key={line.item.id}>
            <div><strong>{line.item.name}</strong><span>{money(line.item.price)} c/u</span></div>
            <div className="quantity-control">
              <button type="button" aria-label={`Quitar una unidad de ${line.item.name}`} onClick={() => setCart(current => current.flatMap(entry => entry.item.id !== line.item.id ? [entry] : entry.quantity > 1 ? [{ ...entry, quantity: entry.quantity - 1 }] : []))}>−</button>
              <span>{line.quantity}</span>
              <button type="button" aria-label={`Agregar una unidad de ${line.item.name}`} disabled={line.quantity >= 1000} onClick={() => addToCart(line.item)}>+</button>
            </div>
            <input aria-label={`Notas para ${line.item.name}`} placeholder="Nota (opcional)" maxLength={300} value={line.notes} onChange={event => setCart(current => current.map(entry => entry.item.id === line.item.id ? { ...entry, notes: event.target.value } : entry))} />
          </div>)}
          {cart.length === 0 && <div className="cart-empty"><span>🧾</span><strong>Tu pedido está vacío</strong><p>Agrega productos del menú para continuar.</p></div>}
        </div>
        {customerSession
          ? <div className="customer-profile-summary"><strong>Pedido para {customerSession.name}</strong><span>{customerSession.phone} · {customerSession.email}</span></div>
          : <div className="customer-profile-summary customer-reservation-login">
              <strong>Necesitas iniciar sesión para enviar el pedido</strong>
              <span>Se conservarán tu carrito y los datos de entrega.</span>
              <a className="button primary" href={`/cliente?return=${encodeURIComponent(window.location.pathname + window.location.search)}`} onClick={goToCustomerLogin}>Iniciar sesión</a>
            </div>}
        <label>¿Cómo quieres recibir tu pedido?<select value={orderType} onChange={event => {
          const nextOrderType = event.target.value as 'DineIn' | 'Takeaway' | 'Delivery' | ''
          setOrderType(nextOrderType)
          if (nextOrderType === 'Delivery')
            setDeliveryDetectionRequest(request => request + 1)
        }} required>
          <option value="" disabled>Selecciona una opción</option>
          <option value="DineIn">En mesa (consumir aquí)</option>
          <option value="Delivery">A domicilio</option>
          <option value="Takeaway">Para recoger</option>
        </select></label>
        {orderType === 'Delivery' && <>
          <label>Dirección de entrega<textarea value={address} onChange={event => setAddress(event.target.value)} minLength={5} maxLength={300} required /></label>
          <div className="location-map-field">
            <strong>Ubicación de entrega</strong>
            <LocationMap
              value={deliveryLocation}
              origin={menu && menu.latitude != null && menu.longitude != null
                ? { latitude: menu.latitude, longitude: menu.longitude }
                : null}
              searchAreaCity={customerSession?.city}
              searchAreaDepartment={customerSession?.department}
              searchAreaCountry={customerSession?.country}
              requireSearchArea
              detectionRequest={deliveryDetectionRequest}
              onSearchAreaSave={customerSession ? saveCustomerSearchArea : undefined}
              onChange={setDeliveryLocation}
            />
          </div>
        </>}
        <div className="customer-total"><span>Total</span><strong>{money(total)}</strong></div>
        <button className="button primary full" type="submit" disabled={busy || cart.length === 0 || !customerSession}>{busy ? 'Enviando…' : 'Enviar pedido'}</button>
        <p className="secure-note">El pago no se procesa en línea; se coordina al recoger o recibir el pedido.</p>
      </form> : <form className="customer-cart customer-reservation-form" onSubmit={event => void submitReservation(event)}>
        <div className="cart-title"><div><p className="eyebrow">TU VISITA</p><h2>Solicitar reserva</h2></div></div>
        {lastReservation && <div className="reservation-summary" role="status">
          <div><span aria-hidden="true">✅</span><strong>¡Reserva confirmada!</strong></div>
          <dl>
            <dt>A nombre de</dt><dd>{lastReservation.name}</dd>
            <dt>Cuándo</dt><dd>{new Date(lastReservation.at).toLocaleString('es', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}</dd>
            <dt>Personas</dt><dd>{lastReservation.people}</dd>
            <dt>Mesa</dt><dd>{lastReservation.table ?? 'La asigna el restaurante'}</dd>
            {lastReservation.notes && <><dt>Nota</dt><dd>{lastReservation.notes}</dd></>}
            {lastReservation.email && <><dt>Confirmación</dt><dd>Enviada a {lastReservation.email}</dd></>}
          </dl>
          <p>La mesa queda bloqueada desde una hora antes hasta una hora después. Si no puedes asistir, avisa al restaurante.</p>
          <button type="button" className="text-button" onClick={() => setLastReservation(null)}>Hacer otra reserva</button>
        </div>}
        <p className="muted">Tu reserva queda confirmada al instante{emailEnabled ? ' y te enviamos el aviso por correo si dejas tu dirección' : ''}.</p>
        {customerSession
          ? <div className="customer-profile-summary"><strong>Reserva para {customerSession.name}</strong><span>{customerSession.phone} · {customerSession.email}</span></div>
          : <div className="customer-profile-summary customer-reservation-login">
              <strong>Necesitas iniciar sesión para reservar</strong>
              <span>Tu cuenta permitirá ver y cancelar tus reservas.</span>
              <a className="button primary" href={`/cliente?return=${encodeURIComponent(window.location.pathname + window.location.search)}`} onClick={goToCustomerLogin}>Iniciar sesión</a>
            </div>}
        <label>Fecha y hora<input id="reservation-datetime" type="datetime-local" value={reservationDateTime} min={localDateTimeInput(new Date(Date.now() + 30 * 60_000))} max={localDateTimeInput(new Date(Date.now() + 180 * 24 * 60 * 60_000))} onChange={event => void changeReservationDateTime(event.target.value)} disabled={reservationLockBusy} required /></label>
        <label>Personas<input type="number" min="1" max="20" value={reservationPartySize} onChange={event => setReservationPartySize(event.target.value)} required /></label>
        {selectedTableId && <div className="reservation-selected-table">
          <span>Mesa seleccionada</span>
          <strong>{publicFloorPlan.tables.find(table => table.id === selectedTableId)?.name}</strong>
          <button type="button" className="text-button" onClick={() => void clearSelectedReservationTable()} disabled={reservationLockBusy}>Cambiar</button>
        </div>}
        <label>Nota para el restaurante (opcional)<textarea value={reservationNotes} onChange={event => setReservationNotes(event.target.value)} maxLength={500} placeholder="Por ejemplo, una silla para bebé" /></label>
        <button className="button primary full" type="submit" disabled={busy || reservationLockBusy || !customerSession}>{busy ? 'Enviando…' : 'Solicitar reserva'}</button>
        <p className="secure-note">La mesa se bloquea desde una hora antes hasta una hora después; deja al menos dos horas entre reservas de la misma mesa.</p>
      </form>}
      </div>
    </>}
    {customerSession && <CustomerReservationsDashboard
      reservations={customerReservations}
      busy={reservationsBusy}
      onRefresh={() => void loadCustomerReservations(customerSession.token)}
      scopeText="Tus reservas en este restaurante, separadas por estado."
    />}
    {customerSession && <section className="customer-orders">
      <div className="section-heading"><div><p className="eyebrow">TU CUENTA</p><h2>Mis pedidos</h2><p className="muted">Solo tú puedes consultar los pedidos enviados desde esta cuenta.</p></div>
        <button type="button" className="button secondary" onClick={() => void loadCustomerOrders(customerSession.token)} disabled={ordersBusy}>{ordersBusy ? 'Actualizando…' : 'Actualizar'}</button>
      </div>
      <div className="customer-orders-list">
        {customerOrders.map(order => <article className="customer-order-card" key={order.id}>
          <div className="customer-order-heading"><div><strong>{order.restaurantName ? `${order.restaurantName} · ` : ''}Pedido n.º {order.number}</strong><span>{new Date(order.createdAt).toLocaleString('es')}</span></div><b>{money(order.total)}</b></div>
          <p>{order.items.map(item => `${item.quantity} × ${item.name}`).join(', ')}</p>
          <OrderTracking order={order} />
          <div><span className="status-pill">{statusLabels[order.status]}</span><span>{order.isPaid ? 'Pagado' : 'Pago pendiente'}</span></div>
        </article>)}
        {!ordersBusy && customerOrders.length === 0 && <p className="muted">Todavía no tienes pedidos asociados a esta cuenta.</p>}
      </div>
    </section>}
    <footer className="customer-footer">Menú digital · Mesa Cloud</footer>
    {reservationToast && <div className="reservation-toast reservation-toast-warning" role="status" aria-live="polite">
      <span aria-hidden="true">!</span>{reservationToast}
    </div>}
  </main>
}

function CustomerAccountPortal() {
  const [session, setSession] = useState<CustomerSession | null>(() => {
    try {
      const saved = sessionStorage.getItem(CUSTOMER_SESSION_KEY)
      const parsed = saved ? JSON.parse(saved) as CustomerSession : null
      return parsed?.token && parsed.accountId ? parsed : null
    } catch {
      return null
    }
  })
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [locationArea, setLocationArea] = useState<LocationArea>({ city: '', department: '', country: '' })
  const [restaurants, setRestaurants] = useState<PublicRestaurant[]>([])
  const [knownRestaurants, setKnownRestaurants] = useState<CustomerRestaurant[]>([])
  const [orders, setOrders] = useState<Order[]>([])
  const [reservations, setReservations] = useState<CustomerReservation[]>([])
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(false)
  const [directoryLoading, setDirectoryLoading] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    void fetch(`${API_URL}/api/public/restaurants`)
      .then(async response => {
        if (!response.ok) throw new Error('No se pudo cargar el directorio de restaurantes.')
        setRestaurants(await response.json() as PublicRestaurant[])
      })
      .catch(reason => setError(reason instanceof Error ? reason.message : 'No se pudo cargar el directorio.'))
      .finally(() => setDirectoryLoading(false))
  }, [])

  const loadAccountData = useCallback(async (token: string) => {
    setLoading(true)
    setError('')
    try {
      const headers = { Authorization: `Bearer ${token}` }
      const [restaurantResponse, orderResponse, reservationResponse] = await Promise.all([
        fetch(`${API_URL}/api/customer/restaurants`, { headers }),
        fetch(`${API_URL}/api/customer/orders`, { headers }),
        fetch(`${API_URL}/api/customer/reservations`, { headers })
      ])
      if (restaurantResponse.status === 401 || orderResponse.status === 401 || reservationResponse.status === 401) {
        sessionStorage.removeItem(CUSTOMER_SESSION_KEY)
        setSession(null)
        throw new Error('Tu sesión venció. Inicia sesión nuevamente.')
      }
      if (!restaurantResponse.ok || !orderResponse.ok || !reservationResponse.ok)
        throw new Error('No se pudieron cargar tus restaurantes, pedidos y reservas.')
      setKnownRestaurants(await restaurantResponse.json() as CustomerRestaurant[])
      setOrders(await orderResponse.json() as Order[])
      setReservations(await reservationResponse.json() as CustomerReservation[])
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se pudo cargar tu cuenta.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (session) void loadAccountData(session.token)
  }, [session, loadAccountData])
  useEffect(() => {
    if (!session) return
    const timer = window.setInterval(() => void loadAccountData(session.token), 30_000)
    return () => window.clearInterval(timer)
  }, [session, loadAccountData])

  async function submitAuth(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const response = await fetch(`${API_URL}/api/public/customer/${authMode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(authMode === 'register'
          ? { name, phone, email, password, ...locationArea }
          : { email, password })
      })
      const result = await response.json().catch(() => null) as Partial<CustomerSession> & { error?: string; title?: string; errors?: Record<string, string[]> } | null
      if (response.status === 409 && authMode === 'register') {
        setAuthMode('login')
        throw new Error('Ese correo ya tiene una cuenta. Inicia sesión con tu contraseña.')
      }
      if (!response.ok)
        throw new Error(result?.error || result?.title || Object.values(result?.errors || {}).flat().join(' ') || 'No se pudo validar la cuenta.')
      if (!result?.token || !result.accountId || !result.email || !result.name || !result.phone)
        throw new Error('El servidor no devolvió los datos esperados de la cuenta.')
      const newSession: CustomerSession = {
        token: result.token,
        accountId: result.accountId,
        email: result.email,
        name: result.name,
        phone: result.phone,
        city: result.city ?? null,
        department: result.department ?? null,
        country: result.country ?? null
      }
      setSession(newSession)
      let sessionSaved = true
      try {
        sessionStorage.setItem(CUSTOMER_SESSION_KEY, JSON.stringify(newSession))
      } catch {
        sessionSaved = false
      }
      setPassword('')
      setMessage(sessionSaved
        ? authMode === 'register' ? 'Tu cuenta global está lista para usar en distintos restaurantes.' : 'Iniciaste sesión correctamente.'
        : 'Iniciaste sesión, pero el navegador no pudo guardar la sesión; permanecerá activa solo hasta que cierres esta pestaña.')
      const returnUrl = new URLSearchParams(window.location.search).get('return')
      if (returnUrl?.startsWith('/'))
        window.location.href = returnUrl
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se pudo validar la cuenta.')
    } finally {
      setBusy(false)
    }
  }

  function signOut() {
    sessionStorage.removeItem(CUSTOMER_SESSION_KEY)
    setSession(null)
    setKnownRestaurants([])
    setOrders([])
    setMessage('Cerraste sesión.')
  }

  const visibleRestaurants = [
    ...restaurants.map(restaurant => ({ ...restaurant, isKnown: false })),
    ...knownRestaurants
      .filter(known => !restaurants.some(publicRestaurant => publicRestaurant.id === known.id))
      .map(restaurant => ({ ...restaurant, isKnown: true }))
  ]

  return <main className="customer-shell">
    <header className="customer-header account-portal-header">
      <a href="/cliente" className="customer-brand"><span className="brand-mark">M</span><span>Mesa Cloud · Clientes</span></a>
      <div><p className="eyebrow">CUENTA GLOBAL</p><h1>{session ? `Hola, ${session.name}` : 'Encuentra tu próximo pedido'}</h1></div>
      <div className="customer-account-menu">
        {session
          ? <><a className="button secondary restaurant-login-link" href="/">Acceso del restaurante</a><button type="button" className="button secondary" onClick={signOut}>Cerrar sesión</button></>
          : <><span className="customer-header-note">Puedes explorar sin cuenta</span><a className="button secondary restaurant-login-link" href="/">Acceso del restaurante</a></>}
      </div>
    </header>
    {error && <div className="alert error" role="alert">{error}</div>}
    {message && <div className="alert success" role="status">{message}</div>}
    <section className="customer-discovery-hero">
      <div className="discovery-hero-copy">
        <span className="discovery-kicker"><span /> SABORES CERCA DE TI</span>
        <h2>¿Qué se te antoja <em>hoy?</em></h2>
        <p>Descubre restaurantes, explora sus menús y pide a tu manera.</p>
        <a className="discovery-hero-cta" href="#customer-restaurants">Explorar restaurantes <span>↓</span></a>
      </div>
      <div className="discovery-hero-art" aria-hidden="true">
        <span className="hero-art-spark">✦</span>
        <span className="hero-art-dish">🍔</span>
        <span className="hero-art-tag">¡A COMER!</span>
        <span className="hero-art-orbit" />
      </div>
    </section>
    {!session && <form className="customer-auth-card global-customer-auth" onSubmit={event => void submitAuth(event)}>
      <div className="customer-auth-heading">
        <div><p className="eyebrow">TU CUENTA DE CLIENTE</p><h2>{authMode === 'register' ? 'Crear cuenta global' : 'Iniciar sesión'}</h2></div>
        <div className="customer-auth-tabs">
          <button type="button" className={authMode === 'login' ? 'chip selected' : 'chip'} onClick={() => setAuthMode('login')}>Entrar</button>
          <button type="button" className={authMode === 'register' ? 'chip selected' : 'chip'} onClick={() => setAuthMode('register')}>Crear cuenta</button>
        </div>
      </div>
      {authMode === 'register' && <>
        <label>Nombre<input autoComplete="name" value={name} onChange={event => setName(event.target.value)} maxLength={120} required /></label>
        <label>Teléfono<input type="tel" autoComplete="tel" value={phone} onChange={event => setPhone(event.target.value)} maxLength={30} placeholder="+57 300 123 4567" required /></label>
        <LocationAreaFields
          className="customer-location-area-fields"
          value={locationArea}
          onChange={setLocationArea}
        />
      </>}
      <label>Correo electrónico<input type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} maxLength={254} required /></label>
      <label>Contraseña<PasswordInput autoComplete={authMode === 'register' ? 'new-password' : 'current-password'} value={password} onChange={event => setPassword(event.target.value)} minLength={authMode === 'register' ? 12 : undefined} maxLength={256} required /></label>
      {authMode === 'register' && <p className="secure-note">Haz clic en país, departamento o ciudad para desplegar opciones, o escribe para filtrarlas. El departamento es opcional; las direcciones se buscan con Photon/OpenStreetMap. Usa al menos 12 caracteres.</p>}
      <button className="button primary" type="submit" disabled={busy}>{busy ? 'Validando…' : authMode === 'register' ? 'Crear cuenta' : 'Iniciar sesión'}</button>
    </form>}
    <section className="customer-orders customer-directory-section" id="customer-restaurants">
      <div className="section-heading"><div><p className="eyebrow">DIRECTORIO</p><h2>Encuentra tu próximo favorito</h2><p className="muted">Explora los menús sin iniciar sesión. Puedes hacer pedidos como invitado.</p></div></div>
      <div className="customer-directory-grid">
        {visibleRestaurants.map(restaurant => <article className="customer-directory-card" key={restaurant.id}>
          <div className="directory-card-copy"><span className="directory-card-icon" aria-hidden="true">{restaurant.isKnown ? '♥' : '✦'}</span><div><p className="eyebrow">{restaurant.isKnown ? 'YA LO CONOCES' : 'MENÚ PÚBLICO'}</p><h3>{restaurant.name}</h3><span className="directory-card-hint">{restaurant.address || 'Mira qué hay para pedir hoy'}</span></div></div>
          <div className="directory-card-actions">
            <a className="button secondary" href={`/?menu=${encodeURIComponent(restaurant.id)}&intent=reservation`}>Reservar mesa</a>
            <a className="button primary" href={`/?menu=${encodeURIComponent(restaurant.id)}`}>Ver menú <span aria-hidden="true">→</span></a>
          </div>
        </article>)}
        {!directoryLoading && !loading && visibleRestaurants.length === 0 && <p className="muted">Aún no hay restaurantes publicados. También puedes abrir un menú usando el enlace que te compartieron.</p>}
      </div>
    </section>
    {session && <CustomerReservationsDashboard
      reservations={reservations}
      busy={loading}
      scopeText="Tus reservas en todos los restaurantes, separadas por estado."
      showRestaurant
    />}
    {session && <section className="customer-orders">
      <div className="section-heading"><div><p className="eyebrow">TU CUENTA</p><h2>Mis pedidos</h2><p className="muted">Solo aparecen pedidos enviados mientras tenías sesión iniciada.</p></div>
        <button type="button" className="button secondary" onClick={() => void loadAccountData(session.token)} disabled={loading}>{loading ? 'Actualizando…' : 'Actualizar'}</button>
      </div>
      <div className="customer-orders-list">
        {orders.map(order => <article className="customer-order-card" key={order.id}>
          <div className="customer-order-heading"><div><strong>{order.restaurantName || 'Restaurante'} · pedido n.º {order.number}</strong><span>{new Date(order.createdAt).toLocaleString('es')}</span></div><b>{money(order.total)}</b></div>
          <p>{order.items.map(item => `${item.quantity} × ${item.name}`).join(', ')}</p>
          <OrderTracking order={order} />
          <div><span className="status-pill">{statusLabels[order.status]}</span><span>{order.isPaid ? 'Pagado' : 'Pago pendiente'}</span></div>
        </article>)}
        {!loading && orders.length === 0 && <p className="muted">Todavía no tienes pedidos asociados a esta cuenta.</p>}
      </div>
    </section>}
    <footer className="customer-footer">Menús públicos · Mesa Cloud</footer>
  </main>
}

function AppRoot() {
  const query = new URLSearchParams(window.location.search)
  if (window.location.pathname.replace(/\/+$/, '') === '/cliente' || query.has('customer')) return <CustomerAccountPortal />
  const restaurantId = query.get('menu')
  return restaurantId ? <CustomerPortal restaurantId={restaurantId} /> : <App />
}

export default AppRoot
