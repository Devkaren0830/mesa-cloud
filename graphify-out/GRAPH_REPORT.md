# Graph Report - Restaurante  (2026-11-18)

## Corpus Check
- 28 files · ~33,742 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 5 file(s) not represented in the graph (top: .example 2, (none) 2, .css 1)

## Summary
- 430 nodes · 725 edges · 37 communities (21 shown, 16 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 2 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `1b77212f`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- App.tsx
- CoreRulesTests
- translateError
- Guid
- List
- frontend/package.json
- compilerOptions
- Program.cs
- db
- TenantGroups
- package.json
- Restaurant.Api.Tests.csproj
- OrderStatus
- PaymentMethod
- UserRole
- TableLayoutRequest
- DailyReport
- OrderType
- CustomerPortal
- CreateUserRequest
- CustomerLoginRequest
- AppRoot
- CustomerRegisterRequest
- CustomerReservationStatusRequest
- DiscountType
- money
- DirectoryVisibilityResponse
- LoginRequest
- LoginResponse
- MenuItemRequest
- RegisterRequest
- RestoreTableRequest
- TableOccupancyRequest
- TableRequest
- dev-api.mjs
- AuthToken.CreateToken
- TableReservationCheck

## God Nodes (most connected - your core abstractions)
1. `translateError()` - 32 edges
2. `FloorPlanPanel()` - 27 edges
3. `api()` - 25 edges
4. `App()` - 23 edges
5. `compilerOptions` - 19 edges
6. `CoreRulesTests` - 18 edges
7. `TablesPage()` - 15 edges
8. `CustomerPortal()` - 12 edges
9. `saveFloorObjects()` - 11 edges
10. `OrderStatus` - 11 edges

## Surprising Connections (you probably didn't know these)
- `App()` --calls--> `toCents()`  [EXTRACTED]
  frontend/src/App.tsx → frontend/src/App.tsx  _Bridges community 25 → community 2_
- `CustomerPortal()` --calls--> `toCents()`  [EXTRACTED]
  frontend/src/App.tsx → frontend/src/App.tsx  _Bridges community 25 → community 18_
- `CustomerAccountPortal()` --calls--> `money()`  [EXTRACTED]
  frontend/src/App.tsx → frontend/src/App.tsx  _Bridges community 25 → community 21_
- `TablesPage()` --calls--> `localDateTimeInput()`  [EXTRACTED]
  frontend/src/App.tsx → frontend/src/App.tsx  _Bridges community 18 → community 2_
- `AppRoot()` --calls--> `App()`  [EXTRACTED]
  frontend/src/App.tsx → frontend/src/App.tsx  _Bridges community 2 → community 21_

## Import Cycles
- None detected.

## Communities (37 total, 16 thin omitted)

### Community 0 - "App.tsx"
Cohesion: 0.06
Nodes (31): activityLabels, CartLine, Category, Customer, CustomerReservation, CustomerRestaurant, CustomerSession, DiningTable (+23 more)

### Community 1 - "CoreRulesTests"
Cohesion: 0.08
Nodes (9): AccountIdentity, CustomerAccountRules, CustomerContactRules, FloorPlanPlacementRules, OrderPricing, PasswordHash, PricingResult, StaffReservationRules (+1 more)

### Community 2 - "translateError"
Cohesion: 0.08
Nodes (45): AccountPanel(), changePassword(), api(), App(), authenticate(), checkout(), checkoutCustomerOrder(), loadReport() (+37 more)

### Community 3 - "Guid"
Cohesion: 0.09
Nodes (15): CustomerLoginResponse, CustomerReservationRequest, CustomerReservationResponse, CustomerResponse, CustomerRestaurantResponse, MarkFloorShapeAsTableRequest, MutableOrderResponse, Items (+7 more)

### Community 4 - "List"
Cohesion: 0.15
Nodes (7): CategoryResponse, FloorPlanDocument, FloorPlanObject, MenuItemResponse, PublicFloorPlanResponse, PublicMenuResponse, PublicTableResponse

### Community 5 - "frontend/package.json"
Cohesion: 0.09
Nodes (28): dependencies, @microsoft/signalr@^9.0.6, react@^19.1.0, react-dom@^19.1.0, vite@^6.3.5, @vitejs/plugin-react@^4.4.1, devDependencies, @types/react@^19.1.2 (+20 more)

### Community 6 - "compilerOptions"
Cohesion: 0.10
Nodes (20): compilerOptions, allowImportingTsExtensions, isolatedModules, jsx, lib, module, moduleDetection, moduleResolution (+12 more)

### Community 7 - "Program.cs"
Cohesion: 0.08
Nodes (7): Audit, CategoryRequest, ChangePasswordRequest, Database, DirectoryVisibilityRequest, Program, ReservationTables

### Community 8 - "db"
Cohesion: 0.12
Nodes (16): environment, healthcheck, image, ports, volumes, POSTGRES_DB, POSTGRES_PASSWORD, POSTGRES_USER (+8 more)

### Community 9 - "TenantGroups"
Cohesion: 0.24
Nodes (3): KitchenHub, RestaurantUpdatesHub, TenantGroups

### Community 10 - "package.json"
Cohesion: 0.20
Nodes (11): devDependencies, concurrently@^9.2.1, dotenv-cli@^10.0.0, name, private, scripts, build, dev (+3 more)

### Community 11 - "Restaurant.Api.Tests.csproj"
Cohesion: 0.18
Nodes (9): net10.0, net10.0, Microsoft.AspNetCore.Authentication.JwtBearer (10.0.0), Microsoft.NET.Test.Sdk (17.14.1), Npgsql (10.0.0), xunit (2.9.3), xunit.runner.visualstudio (3.1.5), Microsoft.NET.Sdk (+1 more)

### Community 12 - "OrderStatus"
Cohesion: 0.22
Nodes (8): OrderStatus, Cancelled, Completed, Pending, Preparing, Ready, Served, UpdateOrderStatusRequest

### Community 13 - "PaymentMethod"
Cohesion: 0.40
Nodes (4): CheckoutRequest, PaymentMethod, Card, Cash

### Community 14 - "UserRole"
Cohesion: 0.40
Nodes (5): UserRole, Administrator, Cashier, Kitchen, Manager

### Community 17 - "OrderType"
Cohesion: 0.18
Nodes (9): CreateOrderLineRequest, CreateOrderRequest, CustomerCreateOrderRequest, OrderType, Delivery, DineIn, QuickSale, Takeaway (+1 more)

### Community 18 - "CustomerPortal"
Cohesion: 0.22
Nodes (6): CustomerPortal(), submitReservation(), DishImage(), FitScale(), localDateTimeInput(), openForm()

### Community 24 - "DiscountType"
Cohesion: 0.67
Nodes (3): DiscountType, Fixed, Percent

### Community 25 - "money"
Cohesion: 0.67
Nodes (3): CustomersPanel(), money(), toCents()

### Community 37 - "dev-api.mjs"
Cohesion: 0.24
Nodes (5): apiDir, restart(), root, start(), stop()

### Community 39 - "TableReservationCheck"
Cohesion: 0.40
Nodes (5): TableReservationCheck, Busy, NotFound, Ok, OverCapacity

## Knowledge Gaps
- **32 isolated node(s):** `Microsoft.AspNetCore.Authentication.JwtBearer (10.0.0)`, `Microsoft.NET.Test.Sdk (17.14.1)`, `Npgsql (10.0.0)`, `xunit (2.9.3)`, `xunit.runner.visualstudio (3.1.5)` (+27 more)
  These have ≤1 connection - possible missing edges. (Counts symbols only; 189 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **16 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `FloorPlanPanel()` connect `translateError` to `App.tsx`, `CustomerPortal`?**
  _High betweenness centrality (0.019) - this node is a cross-community bridge._
- **What connects `Microsoft.AspNetCore.Authentication.JwtBearer (10.0.0)`, `Microsoft.NET.Test.Sdk (17.14.1)`, `Npgsql (10.0.0)` to the rest of the system?**
  _32 weakly-connected nodes found - possible missing edges._
- **Should `App.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.0625 - nodes in this community are weakly interconnected._
- **Why does `CustomerAccountRules` connect `CoreRulesTests` to `Program.cs`?**
  _High betweenness centrality (0.016) - this node is a cross-community bridge._
- **Should `CoreRulesTests` be split into smaller, more focused modules?**
  _Cohesion score 0.07878787878787878 - nodes in this community are weakly interconnected._
- **Why does `react` connect `frontend/package.json` to `App.tsx`, `AppRoot`?**
  _High betweenness centrality (0.015) - this node is a cross-community bridge._
- **Should `translateError` be split into smaller, more focused modules?**
  _Cohesion score 0.07894736842105263 - nodes in this community are weakly interconnected._