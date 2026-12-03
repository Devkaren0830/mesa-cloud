# Graph Report - Restaurante  (2026-12-03)

## Corpus Check
- 60 files · ~59,597 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 26 file(s) not represented in the graph (top: .xml 12, (none) 6, .example 2)
- WARNING: 26 of 116 files seen (22%) have no supported extractor and are missing from this graph entirely. It may look complete while representing only part of the codebase.

## Summary
- 779 nodes · 1307 edges · 75 communities (31 shown, 44 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 4 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `6da391fc`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- App.tsx
- CoreRulesTests
- translateError
- Guid
- FloorPlanObject
- frontend/package.json
- compilerOptions
- Program.cs
- db
- AuthToken.CreateToken
- package.json
- Restaurant.Api.Tests.csproj
- PublicOrderIdempotency.FindAsync
- PaymentMethod
- steps
- PermissionCache
- DailyReport
- FloorPlanPanel
- CustomerPortal
- CategoryRequest
- App
- CustomerAccountPortal
- services
- CustomerPortal
- isolation-check.mjs
- TableLayoutRequest
- ExampleInstrumentedTest.java
- LocationMap
- searchLocationOptions
- TableReservationCheck
- UserRole
- CreateUserRequest
- CustomerLoginResponse
- com.getcapacitor.BridgeActivity
- CustomerReservationStatusRequest
- CustomerRestaurantResponse
- dev-api.mjs
- CustomerSearchAreaRequest
- ChangePasswordRequest
- CurrentAccessResponse
- CustomerLoginRequest
- DirectoryVisibilityRequest
- CustomerRegisterRequest
- DirectoryVisibilityResponse
- LoginRequest
- CustomerSearchAreaResponse
- LoginResponse
- EmailSettings
- isolation-check.mjs
- email-check.mjs
- cleanup-test-data.sh
- MarkFloorShapeAsTableRequest
- smtp-sink.mjs
- MenuItemRequest
- PublicRestaurantResponse
- RegisterRequest
- ReservationTableLockRequest
- ReservationTableLockResponse
- ResetPasswordRequest
- RestaurantProfileRequest
- RestaurantProfileResponse
- RestoreTableRequest
- TableOccupancyRequest
- RoleChangeRequest
- StaffReservationRequest
- TableRequest
- TableResponse
- UserActiveRequest

## God Nodes (most connected - your core abstractions)
1. `translateError()` - 42 edges
2. `api()` - 31 edges
3. `App()` - 30 edges
4. `FloorPlanPanel()` - 28 edges
5. `CustomerPortal()` - 25 edges
6. `CoreRulesTests` - 21 edges
7. `TablesPage()` - 19 edges
8. `compilerOptions` - 19 edges
9. `LocationMap()` - 13 edges
10. `EmailSettings` - 13 edges

## Surprising Connections (you probably didn't know these)
- `CustomerPortal()` --calls--> `toCents()`  [EXTRACTED]
  frontend/src/App.tsx → frontend/src/App.tsx  _Bridges community 20 → community 23_
- `CustomerAccountPortal()` --calls--> `money()`  [EXTRACTED]
  frontend/src/App.tsx → frontend/src/App.tsx  _Bridges community 20 → community 21_
- `CustomerPortal()` --calls--> `localDateTimeInput()`  [EXTRACTED]
  frontend/src/App.tsx → frontend/src/App.tsx  _Bridges community 18 → community 23_
- `parsePhotonResults()` --calls--> `isRecord()`  [EXTRACTED]
  frontend/src/App.tsx → frontend/src/App.tsx  _Bridges community 28 → community 27_
- `LocationAreaAutocomplete()` --calls--> `searchLocationOptions()`  [EXTRACTED]
  frontend/src/App.tsx → frontend/src/App.tsx  _Bridges community 28 → community 21_

## Import Cycles
- None detected.

## Communities (75 total, 44 thin omitted)

### Community 0 - "App.tsx"
Cohesion: 0.04
Nodes (48): activityLabels, AddressSearchResult, ALL_PERMISSIONS, CartLine, Category, cityCatalogs, Coordinates, CountryCatalogEntry (+40 more)

### Community 1 - "CoreRulesTests"
Cohesion: 0.05
Nodes (15): AccountIdentity, ContactEmailRules, CustomerAccountRules, CustomerContactRules, CustomerSearchAreaRules, FloorPlanPlacementRules, GeoCoordinateRules, OrderPricing (+7 more)

### Community 2 - "translateError"
Cohesion: 0.17
Nodes (24): changePassword(), api(), checkoutCustomerOrder(), addTable(), restoreTable(), toggleTableOccupancy(), submit(), updateMenuItem() (+16 more)

### Community 3 - "Guid"
Cohesion: 0.08
Nodes (13): CustomerReservationRequest, CustomerReservationResponse, CustomerResponse, KitchenHub, PermissionClaimsTransformation, PublicOrderIdempotency, PublicReservationHub, ReservationTableLocks (+5 more)

### Community 4 - "FloorPlanObject"
Cohesion: 0.24
Nodes (5): FloorPlanDefaults, FloorPlanDocument, FloorPlanObject, PublicFloorPlanResponse, PublicTableResponse

### Community 5 - "frontend/package.json"
Cohesion: 0.05
Nodes (47): config, dependencies, @capacitor/android@^7.6.11, @capacitor/core@^7.6.11, @capacitor/geolocation@^7.1.8, leaflet@^1.9.4, @microsoft/signalr@^9.0.6, react@^19.1.0 (+39 more)

### Community 6 - "compilerOptions"
Cohesion: 0.10
Nodes (20): compilerOptions, allowImportingTsExtensions, isolatedModules, jsx, lib, module, moduleDetection, moduleResolution (+12 more)

### Community 7 - "Program.cs"
Cohesion: 0.09
Nodes (7): Audit, Database, Program, ReservationDuplicates, ReservationTables, RoleAssignment, RoleStore

### Community 8 - "db"
Cohesion: 0.12
Nodes (16): environment, healthcheck, image, ports, volumes, POSTGRES_DB, POSTGRES_PASSWORD, POSTGRES_USER (+8 more)

### Community 10 - "package.json"
Cohesion: 0.16
Nodes (13): devDependencies, concurrently@^9.2.1, dotenv-cli@^10.0.0, name, private, scripts, android:debug, android:release (+5 more)

### Community 11 - "Restaurant.Api.Tests.csproj"
Cohesion: 0.17
Nodes (10): net10.0, net10.0, MailKit (5.0.0), Microsoft.AspNetCore.Authentication.JwtBearer (10.0.0), Microsoft.NET.Test.Sdk (17.14.1), Npgsql (10.0.0), xunit (2.9.3), xunit.runner.visualstudio (3.1.5) (+2 more)

### Community 12 - "PublicOrderIdempotency.FindAsync"
Cohesion: 0.07
Nodes (28): CategoryResponse, CreateOrderLineRequest, CreateOrderRequest, CustomerCreateOrderRequest, DiscountType, Fixed, Percent, MenuItemResponse (+20 more)

### Community 13 - "PaymentMethod"
Cohesion: 0.40
Nodes (4): CheckoutRequest, PaymentMethod, Card, Cash

### Community 14 - "steps"
Cohesion: 0.06
Nodes (34): ASPNETCORE_URLS, ConnectionStrings__RestaurantDb, Jwt__Key, PGPASSWORD, POSTGRES_DB, POSTGRES_PASSWORD, POSTGRES_USER, Reports__TimeZone (+26 more)

### Community 17 - "FloorPlanPanel"
Cohesion: 0.17
Nodes (15): boundsOverlap(), canFitChairs(), FloorPlanPanel(), arrangeTables(), cancelPendingFigure(), convertSelectedFigureToTable(), deleteSelectedObject(), finishDrawing() (+7 more)

### Community 18 - "CustomerPortal"
Cohesion: 0.21
Nodes (9): chairPositions(), FitScale(), localDateTimeInput(), TablesPage(), openForm(), selectTable(), submitReservation(), useEmailEnabled() (+1 more)

### Community 20 - "App"
Cohesion: 0.13
Nodes (20): AccountPanel(), App(), authenticate(), checkout(), exitPreview(), loadReport(), recordPayment(), retryPayment() (+12 more)

### Community 21 - "CustomerAccountPortal"
Cohesion: 0.25
Nodes (6): CustomerAccountPortal(), CustomerReservationsDashboard(), LocationAreaAutocomplete(), LocationAreaFields(), OrderTracking(), PasswordInput()

### Community 22 - "services"
Cohesion: 0.10
Nodes (19): generateValue, key, sync, value, destination, source, type, services (+11 more)

### Community 23 - "CustomerPortal"
Cohesion: 0.24
Nodes (8): CustomerPortal(), changeReservationDateTime(), clearSelectedReservationTable(), releaseReservationLock(), renderReservationTable(), reservationLockUrl(), selectReservationTable(), submitReservation()

### Community 24 - "isolation-check.mjs"
Cohesion: 0.14
Nodes (12): adminRole, ALL, call(), cashierRole, failures, future, ghost, matrix (+4 more)

### Community 27 - "LocationMap"
Cohesion: 0.24
Nodes (10): addressPart(), getCurrentDevicePosition(), LocationMap(), saveSearchArea(), useCurrentLocation(), MapSelection(), MapViewport(), parsePhotonResults() (+2 more)

### Community 28 - "searchLocationOptions"
Cohesion: 0.42
Nodes (9): countriesNowData(), displayDepartmentName(), filterLocationOptions(), isRecord(), loadCityCatalog(), loadCountryCatalog(), loadDepartmentCatalog(), normalizeLocationOption() (+1 more)

### Community 29 - "TableReservationCheck"
Cohesion: 0.40
Nodes (5): TableReservationCheck, Busy, NotFound, Ok, OverCapacity

### Community 30 - "UserRole"
Cohesion: 0.40
Nodes (5): UserRole, Administrator, Cashier, Kitchen, Manager

### Community 37 - "dev-api.mjs"
Cohesion: 0.24
Nodes (5): apiDir, restart(), root, start(), stop()

### Community 48 - "EmailSettings"
Cohesion: 0.07
Nodes (18): EmailMessage, EmailQueue, Reader, Settings, EmailSettings, Enabled, EnableSsl, From (+10 more)

### Community 49 - "isolation-check.mjs"
Cohesion: 0.21
Nodes (10): aIds, aTable, call(), check(), denied(), failures, logTestRestaurant(), register() (+2 more)

### Community 50 - "email-check.mjs"
Cohesion: 0.20
Nodes (7): failures, inbox(), noMailFor(), run, tables, tzAt, waitFor()

### Community 51 - "cleanup-test-data.sh"
Cohesion: 0.29
Nodes (7): get(), PGDATABASE, PGHOST, PGPASSWORD, PGPORT, PGUSER, cleanup-test-data.sh script

### Community 53 - "smtp-sink.mjs"
Cohesion: 0.29
Nodes (3): httpPort, messages, smtpPort

## Knowledge Gaps
- **48 isolated node(s):** `MailKit (5.0.0)`, `Microsoft.AspNetCore.Authentication.JwtBearer (10.0.0)`, `Microsoft.NET.Test.Sdk (17.14.1)`, `Npgsql (10.0.0)`, `xunit (2.9.3)` (+43 more)
  These have ≤1 connection - possible missing edges. (Counts symbols only; 338 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **44 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `EmailSettings` connect `EmailSettings` to `Program.cs`?**
  _High betweenness centrality (0.013) - this node is a cross-community bridge._
- **What connects `MailKit (5.0.0)`, `Microsoft.AspNetCore.Authentication.JwtBearer (10.0.0)`, `Microsoft.NET.Test.Sdk (17.14.1)` to the rest of the system?**
  _48 weakly-connected nodes found - possible missing edges._
- **Should `App.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.04081632653061224 - nodes in this community are weakly interconnected._
- **Why does `translateError()` connect `translateError` to `App.tsx`, `FloorPlanPanel`, `CustomerPortal`, `App`, `CustomerPortal`?**
  _High betweenness centrality (0.010) - this node is a cross-community bridge._
- **Should `CoreRulesTests` be split into smaller, more focused modules?**
  _Cohesion score 0.05191146881287726 - nodes in this community are weakly interconnected._
- **Why does `FloorPlanPanel()` connect `FloorPlanPanel` to `App.tsx`, `translateError`, `CustomerPortal`?**
  _High betweenness centrality (0.010) - this node is a cross-community bridge._
- **Should `Guid` be split into smaller, more focused modules?**
  _Cohesion score 0.08141321044546851 - nodes in this community are weakly interconnected._