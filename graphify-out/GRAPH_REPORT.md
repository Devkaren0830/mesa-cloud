# Graph Report - Restaurante  (2026-11-19)

## Corpus Check
- 33 files · ~41,826 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 5 file(s) not represented in the graph (top: .example 2, (none) 2, .css 1)

## Summary
- 513 nodes · 870 edges · 48 communities (21 shown, 27 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 2 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `3dda196c`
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

## God Nodes (most connected - your core abstractions)
1. `translateError()` - 37 edges
2. `api()` - 29 edges
3. `App()` - 28 edges
4. `FloorPlanPanel()` - 27 edges
5. `compilerOptions` - 19 edges
6. `CoreRulesTests` - 18 edges
7. `TablesPage()` - 15 edges
8. `CustomerPortal()` - 12 edges
9. `MutableOrderResponse` - 11 edges
10. `OrderType` - 11 edges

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

## Communities (48 total, 27 thin omitted)

### Community 0 - "App.tsx"
Cohesion: 0.05
Nodes (37): activityLabels, ALL_PERMISSIONS, CartLine, Category, Customer, CustomerReservation, CustomerRestaurant, CustomerSession (+29 more)

### Community 1 - "CoreRulesTests"
Cohesion: 0.07
Nodes (11): AccountIdentity, CustomerAccountRules, CustomerContactRules, FloorPlanPlacementRules, OrderPricing, PasswordHash, Permissions, PricingResult (+3 more)

### Community 2 - "translateError"
Cohesion: 0.09
Nodes (42): changePassword(), api(), checkoutCustomerOrder(), boundsOverlap(), canFitChairs(), chairPositions(), FloorPlanPanel(), addTable() (+34 more)

### Community 3 - "Guid"
Cohesion: 0.09
Nodes (9): AuthToken, KitchenHub, PermissionClaimsTransformation, PublicOrderIdempotency, RestaurantUpdatesHub, RoleAssignmentResult, TenantDatabase, TenantGroups (+1 more)

### Community 4 - "PublicOrderIdempotency.FindAsync"
Cohesion: 0.06
Nodes (29): CreateOrderLineRequest, CreateOrderRequest, CustomerCreateOrderRequest, CustomerReservationRequest, CustomerReservationResponse, CustomerResponse, DiscountType, Fixed (+21 more)

### Community 5 - "frontend/package.json"
Cohesion: 0.10
Nodes (26): dependencies, @microsoft/signalr@^9.0.6, react-dom@^19.1.0, vite@^6.3.5, @vitejs/plugin-react@^4.4.1, devDependencies, @types/react@^19.1.2, @types/react-dom@^19.1.2 (+18 more)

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
Cohesion: 0.18
Nodes (9): CustomerPortal(), submitReservation(), CustomersPanel(), DishImage(), FitScale(), localDateTimeInput(), money(), openForm() (+1 more)

### Community 20 - "App"
Cohesion: 0.17
Nodes (15): AccountPanel(), App(), authenticate(), checkout(), exitPreview(), loadReport(), recordPayment(), retryPayment() (+7 more)

### Community 21 - "AppRoot"
Cohesion: 0.25
Nodes (4): react@^19.1.0, AppRoot(), CustomerAccountPortal(), react

### Community 24 - "isolation-check.mjs"
Cohesion: 0.09
Nodes (21): aIds, aTable, call(), check(), denied(), failures, register(), run (+13 more)

### Community 25 - "FloorPlanObject"
Cohesion: 0.25
Nodes (4): FloorPlanDocument, FloorPlanObject, PublicFloorPlanResponse, PublicTableResponse

### Community 37 - "dev-api.mjs"
Cohesion: 0.24
Nodes (5): apiDir, restart(), root, start(), stop()

### Community 39 - "TableReservationCheck"
Cohesion: 0.40
Nodes (5): TableReservationCheck, Busy, NotFound, Ok, OverCapacity

## Knowledge Gaps
- **32 isolated node(s):** `Ok`, `NotFound`, `OverCapacity`, `Busy`, `Items` (+27 more)
  These have ≤1 connection - possible missing edges. (Counts symbols only; 224 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **27 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `FloorPlanPanel()` connect `translateError` to `App.tsx`, `CustomerPortal`?**
  _High betweenness centrality (0.015) - this node is a cross-community bridge._
- **What connects `Ok`, `NotFound`, `OverCapacity` to the rest of the system?**
  _32 weakly-connected nodes found - possible missing edges._
- **Should `App.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.05263157894736842 - nodes in this community are weakly interconnected._
- **Why does `CustomerAccountRules` connect `CoreRulesTests` to `Program.cs`?**
  _High betweenness centrality (0.013) - this node is a cross-community bridge._
- **Should `CoreRulesTests` be split into smaller, more focused modules?**
  _Cohesion score 0.06894049346879536 - nodes in this community are weakly interconnected._
- **Why does `translateError()` connect `translateError` to `App.tsx`, `CustomerPortal`, `App`?**
  _High betweenness centrality (0.013) - this node is a cross-community bridge._
- **Should `translateError` be split into smaller, more focused modules?**
  _Cohesion score 0.08748114630467571 - nodes in this community are weakly interconnected._