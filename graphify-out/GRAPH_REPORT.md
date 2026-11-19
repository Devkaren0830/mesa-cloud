# Graph Report - Restaurante  (2026-11-19)

## Corpus Check
- 38 files · ~46,007 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 5 file(s) not represented in the graph (top: .example 2, (none) 2, .css 1)

## Summary
- 591 nodes · 1001 edges · 54 communities (26 shown, 28 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 3 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `893a157f`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- App.tsx
- CoreRulesTests
- translateError
- Guid
- PublicOrderIdempotency.FindAsync
- frontend/package.json
- compilerOptions
- Program.cs
- db
- TableLayoutRequest
- package.json
- Restaurant.Api.Tests.csproj
- CustomerLoginRequest
- PaymentMethod
- UserRole
- CategoryResponse
- DailyReport
- CustomerRestaurantResponse
- CustomerPortal
- CreateUserRequest
- App
- AppRoot
- CustomerRegisterRequest
- CustomerReservationStatusRequest
- isolation-check.mjs
- FloorPlanObject
- DirectoryVisibilityResponse
- LoginRequest
- PermissionCache
- CategoryRequest
- CurrentAccessResponse
- ChangePasswordRequest
- RegisterRequest
- RestoreTableRequest
- TableOccupancyRequest
- TableRequest
- CustomerLoginResponse
- dev-api.mjs
- MarkFloorShapeAsTableRequest
- TableReservationCheck
- MenuItemRequest
- DirectoryVisibilityRequest
- PublicRestaurantResponse
- RoleChangeRequest
- LoginResponse
- TableResponse
- ResetPasswordRequest
- UserActiveRequest
- EmailSettings
- isolation-check.mjs
- email-check.mjs
- cleanup-test-data.sh
- AuthToken.CreateToken
- smtp-sink.mjs

## God Nodes (most connected - your core abstractions)
1. `translateError()` - 37 edges
2. `api()` - 29 edges
3. `App()` - 28 edges
4. `FloorPlanPanel()` - 27 edges
5. `compilerOptions` - 19 edges
6. `CoreRulesTests` - 18 edges
7. `TablesPage()` - 16 edges
8. `EmailSettings` - 13 edges
9. `CustomerPortal()` - 13 edges
10. `MutableOrderResponse` - 11 edges

## Surprising Connections (you probably didn't know these)
- `CategoryResponse` --references--> `Guid`  [EXTRACTED]
  backend/Restaurant.Api/Program.cs →   _Bridges community 3 → community 15_
- `CreateOrderLineRequest` --references--> `Guid`  [EXTRACTED]
  backend/Restaurant.Api/Program.cs →   _Bridges community 3 → community 4_
- `CreateUserRequest` --references--> `Guid`  [EXTRACTED]
  backend/Restaurant.Api/Program.cs →   _Bridges community 3 → community 19_
- `CustomerLoginResponse` --references--> `Guid`  [EXTRACTED]
  backend/Restaurant.Api/Program.cs →   _Bridges community 3 → community 36_
- `CustomerRestaurantResponse` --references--> `Guid`  [EXTRACTED]
  backend/Restaurant.Api/Program.cs →   _Bridges community 3 → community 17_

## Import Cycles
- None detected.

## Communities (54 total, 28 thin omitted)

### Community 0 - "App.tsx"
Cohesion: 0.05
Nodes (37): activityLabels, ALL_PERMISSIONS, CartLine, Category, Customer, CustomerReservation, CustomerRestaurant, CustomerSession (+29 more)

### Community 1 - "CoreRulesTests"
Cohesion: 0.06
Nodes (13): AccountIdentity, ContactEmailRules, CustomerAccountRules, CustomerContactRules, Enabled, FloorPlanPlacementRules, OrderPricing, PasswordHash (+5 more)

### Community 2 - "translateError"
Cohesion: 0.10
Nodes (40): changePassword(), api(), checkoutCustomerOrder(), boundsOverlap(), canFitChairs(), FloorPlanPanel(), addTable(), arrangeTables() (+32 more)

### Community 3 - "Guid"
Cohesion: 0.11
Nodes (8): KitchenHub, PermissionClaimsTransformation, PublicOrderIdempotency, RestaurantUpdatesHub, RoleAssignmentResult, TenantDatabase, TenantGroups, UserAccess

### Community 4 - "PublicOrderIdempotency.FindAsync"
Cohesion: 0.06
Nodes (29): CreateOrderLineRequest, CreateOrderRequest, CustomerCreateOrderRequest, CustomerReservationRequest, CustomerReservationResponse, CustomerResponse, DiscountType, Fixed (+21 more)

### Community 5 - "frontend/package.json"
Cohesion: 0.09
Nodes (28): dependencies, @microsoft/signalr@^9.0.6, react@^19.1.0, react-dom@^19.1.0, vite@^6.3.5, @vitejs/plugin-react@^4.4.1, devDependencies, @types/react@^19.1.2 (+20 more)

### Community 6 - "compilerOptions"
Cohesion: 0.10
Nodes (20): compilerOptions, allowImportingTsExtensions, isolatedModules, jsx, lib, module, moduleDetection, moduleResolution (+12 more)

### Community 7 - "Program.cs"
Cohesion: 0.10
Nodes (6): Audit, Database, Program, ReservationTables, RoleAssignment, RoleStore

### Community 8 - "db"
Cohesion: 0.12
Nodes (16): environment, healthcheck, image, ports, volumes, POSTGRES_DB, POSTGRES_PASSWORD, POSTGRES_USER (+8 more)

### Community 10 - "package.json"
Cohesion: 0.20
Nodes (11): devDependencies, concurrently@^9.2.1, dotenv-cli@^10.0.0, name, private, scripts, build, dev (+3 more)

### Community 11 - "Restaurant.Api.Tests.csproj"
Cohesion: 0.18
Nodes (9): net10.0, net10.0, Microsoft.AspNetCore.Authentication.JwtBearer (10.0.0), Microsoft.NET.Test.Sdk (17.14.1), Npgsql (10.0.0), xunit (2.9.3), xunit.runner.visualstudio (3.1.5), Microsoft.NET.Sdk (+1 more)

### Community 13 - "PaymentMethod"
Cohesion: 0.40
Nodes (4): CheckoutRequest, PaymentMethod, Card, Cash

### Community 14 - "UserRole"
Cohesion: 0.40
Nodes (5): UserRole, Administrator, Cashier, Kitchen, Manager

### Community 15 - "CategoryResponse"
Cohesion: 0.33
Nodes (3): CategoryResponse, MenuItemResponse, PublicMenuResponse

### Community 18 - "CustomerPortal"
Cohesion: 0.16
Nodes (9): chairPositions(), CustomerPortal(), submitReservation(), DishImage(), FitScale(), localDateTimeInput(), TablesPage(), openForm() (+1 more)

### Community 20 - "App"
Cohesion: 0.17
Nodes (15): AccountPanel(), App(), authenticate(), checkout(), exitPreview(), loadReport(), recordPayment(), retryPayment() (+7 more)

### Community 21 - "AppRoot"
Cohesion: 0.22
Nodes (5): AppRoot(), CustomerAccountPortal(), CustomersPanel(), money(), toCents()

### Community 24 - "isolation-check.mjs"
Cohesion: 0.14
Nodes (12): adminRole, ALL, call(), cashierRole, failures, future, ghost, matrix (+4 more)

### Community 25 - "FloorPlanObject"
Cohesion: 0.25
Nodes (4): FloorPlanDocument, FloorPlanObject, PublicFloorPlanResponse, PublicTableResponse

### Community 37 - "dev-api.mjs"
Cohesion: 0.24
Nodes (5): apiDir, restart(), root, start(), stop()

### Community 39 - "TableReservationCheck"
Cohesion: 0.40
Nodes (5): TableReservationCheck, Busy, NotFound, Ok, OverCapacity

### Community 48 - "EmailSettings"
Cohesion: 0.07
Nodes (17): EmailMessage, EmailQueue, Reader, Settings, EmailSettings, EnableSsl, From, FromName (+9 more)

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
- **47 isolated node(s):** `Ok`, `NotFound`, `OverCapacity`, `Busy`, `Host` (+42 more)
  These have ≤1 connection - possible missing edges. (Counts symbols only; 262 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **28 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `EmailSettings` connect `EmailSettings` to `CoreRulesTests`, `Program.cs`?**
  _High betweenness centrality (0.020) - this node is a cross-community bridge._
- **What connects `Ok`, `NotFound`, `OverCapacity` to the rest of the system?**
  _47 weakly-connected nodes found - possible missing edges._
- **Should `App.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.05263157894736842 - nodes in this community are weakly interconnected._
- **Why does `FloorPlanPanel()` connect `translateError` to `App.tsx`, `CustomerPortal`?**
  _High betweenness centrality (0.011) - this node is a cross-community bridge._
- **Should `CoreRulesTests` be split into smaller, more focused modules?**
  _Cohesion score 0.061952074810052604 - nodes in this community are weakly interconnected._
- **Why does `OrderStatus` connect `PublicOrderIdempotency.FindAsync` to `Program.cs`?**
  _High betweenness centrality (0.011) - this node is a cross-community bridge._
- **Should `translateError` be split into smaller, more focused modules?**
  _Cohesion score 0.0971322849213691 - nodes in this community are weakly interconnected._