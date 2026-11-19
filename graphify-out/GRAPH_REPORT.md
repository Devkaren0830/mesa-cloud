# Graph Report - Restaurante  (2026-11-19)

## Corpus Check
- 38 files · ~46,051 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 5 file(s) not represented in the graph (top: .example 2, (none) 2, .css 1)

## Summary
- 593 nodes · 1003 edges · 36 communities (26 shown, 10 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 3 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `4dfa9f16`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- App.tsx
- CoreRulesTests
- translateError
- Guid
- Guid
- frontend/package.json
- compilerOptions
- Program.cs
- db
- TableLayoutRequest
- package.json
- Restaurant.Api.Tests.csproj
- OrderType
- PaymentMethod
- TenantGroups
- OrderStatus
- DailyReport
- CustomerPortal
- CreateUserRequest
- App
- AppRoot
- isolation-check.mjs
- List
- RestoreTableRequest
- CustomerLoginResponse
- dev-api.mjs
- MarkFloorShapeAsTableRequest
- MenuItemRequest
- PublicRestaurantResponse
- LoginResponse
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
  backend/Restaurant.Api/Program.cs →   _Bridges community 4 → community 25_
- `CreateOrderLineRequest` --references--> `Guid`  [EXTRACTED]
  backend/Restaurant.Api/Program.cs →   _Bridges community 4 → community 12_
- `CreateUserRequest` --references--> `Guid`  [EXTRACTED]
  backend/Restaurant.Api/Program.cs →   _Bridges community 4 → community 19_
- `CustomerLoginResponse` --references--> `Guid`  [EXTRACTED]
  backend/Restaurant.Api/Program.cs →   _Bridges community 4 → community 36_
- `LoginResponse` --references--> `Guid`  [EXTRACTED]
  backend/Restaurant.Api/Program.cs →   _Bridges community 4 → community 44_

## Import Cycles
- None detected.

## Communities (36 total, 10 thin omitted)

### Community 0 - "App.tsx"
Cohesion: 0.05
Nodes (37): activityLabels, ALL_PERMISSIONS, CartLine, Category, Customer, CustomerReservation, CustomerRestaurant, CustomerSession (+29 more)

### Community 1 - "CoreRulesTests"
Cohesion: 0.05
Nodes (16): AccountIdentity, ContactEmailRules, CustomerAccountRules, CustomerContactRules, EmailMessage, FloorPlanPlacementRules, OrderPricing, PasswordHash (+8 more)

### Community 2 - "translateError"
Cohesion: 0.10
Nodes (40): changePassword(), api(), checkoutCustomerOrder(), boundsOverlap(), canFitChairs(), FloorPlanPanel(), addTable(), arrangeTables() (+32 more)

### Community 3 - "Guid"
Cohesion: 0.10
Nodes (16): PermissionCache, PermissionClaimsTransformation, RoleAssignment, RoleAssignmentResult, TableReservationCheck, Busy, NotFound, Ok (+8 more)

### Community 4 - "Guid"
Cohesion: 0.11
Nodes (12): CustomerReservationRequest, CustomerReservationResponse, CustomerResponse, CustomerRestaurantResponse, MutableOrderResponse, Items, OrderLineResponse, OrderResponse (+4 more)

### Community 5 - "frontend/package.json"
Cohesion: 0.09
Nodes (28): dependencies, @microsoft/signalr@^9.0.6, react@^19.1.0, react-dom@^19.1.0, vite@^6.3.5, @vitejs/plugin-react@^4.4.1, devDependencies, @types/react@^19.1.2 (+20 more)

### Community 6 - "compilerOptions"
Cohesion: 0.10
Nodes (20): compilerOptions, allowImportingTsExtensions, isolatedModules, jsx, lib, module, moduleDetection, moduleResolution (+12 more)

### Community 7 - "Program.cs"
Cohesion: 0.04
Nodes (18): Audit, CategoryRequest, ChangePasswordRequest, CurrentAccessResponse, CustomerLoginRequest, CustomerRegisterRequest, CustomerReservationStatusRequest, Database (+10 more)

### Community 8 - "db"
Cohesion: 0.12
Nodes (16): environment, healthcheck, image, ports, volumes, POSTGRES_DB, POSTGRES_PASSWORD, POSTGRES_USER (+8 more)

### Community 10 - "package.json"
Cohesion: 0.20
Nodes (11): devDependencies, concurrently@^9.2.1, dotenv-cli@^10.0.0, name, private, scripts, build, dev (+3 more)

### Community 11 - "Restaurant.Api.Tests.csproj"
Cohesion: 0.17
Nodes (10): net10.0, net10.0, MailKit (5.0.0), Microsoft.AspNetCore.Authentication.JwtBearer (10.0.0), Microsoft.NET.Test.Sdk (17.14.1), Npgsql (10.0.0), xunit (2.9.3), xunit.runner.visualstudio (3.1.5) (+2 more)

### Community 12 - "OrderType"
Cohesion: 0.14
Nodes (12): CreateOrderLineRequest, CreateOrderRequest, CustomerCreateOrderRequest, DiscountType, Fixed, Percent, OrderType, Delivery (+4 more)

### Community 13 - "PaymentMethod"
Cohesion: 0.40
Nodes (4): CheckoutRequest, PaymentMethod, Card, Cash

### Community 14 - "TenantGroups"
Cohesion: 0.24
Nodes (3): KitchenHub, RestaurantUpdatesHub, TenantGroups

### Community 15 - "OrderStatus"
Cohesion: 0.22
Nodes (8): OrderStatus, Cancelled, Completed, Pending, Preparing, Ready, Served, UpdateOrderStatusRequest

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

### Community 25 - "List"
Cohesion: 0.13
Nodes (8): CategoryResponse, FloorPlanDocument, FloorPlanObject, MenuItemResponse, PublicFloorPlanResponse, PublicMenuResponse, PublicTableResponse, RoleRequest

### Community 37 - "dev-api.mjs"
Cohesion: 0.24
Nodes (5): apiDir, restart(), root, start(), stop()

### Community 48 - "EmailSettings"
Cohesion: 0.08
Nodes (14): EmailQueue, Reader, Settings, EmailSettings, Enabled, EnableSsl, From, FromName (+6 more)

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
- **48 isolated node(s):** `Ok`, `NotFound`, `OverCapacity`, `Busy`, `Host` (+43 more)
  These have ≤1 connection - possible missing edges. (Counts symbols only; 264 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **10 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `EmailSettings` connect `EmailSettings` to `Program.cs`?**
  _High betweenness centrality (0.020) - this node is a cross-community bridge._
- **What connects `Ok`, `NotFound`, `OverCapacity` to the rest of the system?**
  _48 weakly-connected nodes found - possible missing edges._
- **Should `App.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.05263157894736842 - nodes in this community are weakly interconnected._
- **Why does `FloorPlanPanel()` connect `translateError` to `App.tsx`, `CustomerPortal`?**
  _High betweenness centrality (0.011) - this node is a cross-community bridge._
- **Should `CoreRulesTests` be split into smaller, more focused modules?**
  _Cohesion score 0.051929824561403506 - nodes in this community are weakly interconnected._
- **Why does `OrderStatus` connect `OrderStatus` to `Guid`, `Program.cs`?**
  _High betweenness centrality (0.011) - this node is a cross-community bridge._
- **Should `translateError` be split into smaller, more focused modules?**
  _Cohesion score 0.0971322849213691 - nodes in this community are weakly interconnected._