using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Net.Mail;
using MailKit;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.SignalR;
using Microsoft.IdentityModel.Tokens;
using Npgsql;
using NpgsqlTypes;

var builder = WebApplication.CreateBuilder(args);
var connectionString = builder.Configuration.GetConnectionString("RestaurantDb")
    ?? throw new InvalidOperationException("Configure ConnectionStrings__RestaurantDb before starting the API.");
var jwtKey = builder.Configuration["Jwt:Key"];
if (string.IsNullOrWhiteSpace(jwtKey) || Encoding.UTF8.GetByteCount(jwtKey) < 32)
{
    throw new InvalidOperationException("Configure Jwt__Key with a private random secret of at least 32 characters.");
}

builder.Services.ConfigureHttpJsonOptions(options =>
    options.SerializerOptions.Converters.Add(new JsonStringEnumConverter()));
builder.Services.AddSingleton(NpgsqlDataSource.Create(connectionString));
builder.Services.AddSingleton<IClaimsTransformation, PermissionClaimsTransformation>();
builder.Services.AddSingleton(EmailSettings.FromConfiguration(builder.Configuration));
builder.Services.AddSingleton<EmailQueue>();
builder.Services.AddHostedService<EmailWorker>();
builder.Services.AddSignalR().AddJsonProtocol(options =>
    options.PayloadSerializerOptions.Converters.Add(new JsonStringEnumConverter()));
builder.Services.AddCors(options => options.AddDefaultPolicy(policy =>
{
    var origins = (builder.Configuration["CORS:Origins"]?
        .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries) ?? [])
        .Append("https://localhost")
        .Distinct(StringComparer.OrdinalIgnoreCase)
        .ToArray();
    policy.WithOrigins(origins).AllowAnyHeader().AllowAnyMethod().AllowCredentials();
}));
builder.Services
    .AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidIssuer = "mesa-cloud",
            ValidateAudience = true,
            ValidAudience = "mesa-cloud-pwa",
            ValidateIssuerSigningKey = true,
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtKey)),
            RoleClaimType = "role",
            ValidateLifetime = true,
            ClockSkew = TimeSpan.FromSeconds(30)
        };
        options.MapInboundClaims = false;
        options.Events = new JwtBearerEvents
        {
            OnMessageReceived = context =>
            {
                var token = context.Request.Query["access_token"];
                if (!string.IsNullOrEmpty(token) &&
                    (context.HttpContext.Request.Path.StartsWithSegments("/hubs/kitchen") ||
                     context.HttpContext.Request.Path.StartsWithSegments("/hubs/updates")))
                {
                    context.Token = token;
                }
                return Task.CompletedTask;
            }
        };
    });
builder.Services.AddAuthorization(options =>
{
    // Los permisos salen del rol actual del usuario en la base de datos (PermissionClaimsTransformation).
    options.AddPolicy("Pos", policy => policy.RequireClaim("perm", Permissions.Pos));
    options.AddPolicy("TablesOccupy", policy => policy.RequireClaim("perm", Permissions.TablesOccupy));
    options.AddPolicy("Reservations", policy => policy.RequireClaim("perm", Permissions.ReservationsTable));
    options.AddPolicy("ReservationsManage", policy => policy.RequireClaim("perm", Permissions.ReservationsManage));
    options.AddPolicy("FloorPlanEdit", policy => policy.RequireClaim("perm", Permissions.FloorPlanEdit));
    options.AddPolicy("MenuEdit", policy => policy.RequireClaim("perm", Permissions.MenuEdit));
    options.AddPolicy("Kitchen", policy => policy.RequireClaim("perm", Permissions.KitchenView));
    options.AddPolicy("KitchenDisplay", policy => policy.RequireClaim("perm", Permissions.KitchenView));
    options.AddPolicy("KitchenUpdate", policy => policy.RequireClaim("perm", Permissions.KitchenUpdate));
    options.AddPolicy("ReportsView", policy => policy.RequireClaim("perm", Permissions.ReportsView));
    options.AddPolicy("CustomersView", policy => policy.RequireClaim("perm", Permissions.CustomersView));
    options.AddPolicy("Orders", policy => policy.RequireClaim("staff", "1"));
    options.AddPolicy("CustomerOnly", policy => policy.RequireRole("Customer"));
    options.AddPolicy("AdministratorOnly", policy => policy.RequireClaim("perm", Permissions.Admin));
});
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddPolicy("login", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = 10,
            Window = TimeSpan.FromMinutes(1),
            QueueLimit = 0,
            AutoReplenishment = true
        }));
        options.AddPolicy("register", context => RateLimitPartition.GetFixedWindowLimiter(
            context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 3,
                Window = TimeSpan.FromHours(1),
                QueueLimit = 0,
                AutoReplenishment = true
            }));
        options.AddPolicy("public-order", context => RateLimitPartition.GetFixedWindowLimiter(
            context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 8,
                Window = TimeSpan.FromMinutes(10),
                QueueLimit = 0,
                AutoReplenishment = true
            }));
        options.AddPolicy("public-menu", context => RateLimitPartition.GetFixedWindowLimiter(
            context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 60,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0,
                AutoReplenishment = true
            }));
        options.AddPolicy("customer-register", context => RateLimitPartition.GetFixedWindowLimiter(
            context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 5,
                Window = TimeSpan.FromHours(1),
                QueueLimit = 0,
                AutoReplenishment = true
            }));
});

var app = builder.Build();
app.UseRouting();
app.UseCors();
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();

await Database.InitializeAsync(app.Services.GetRequiredService<NpgsqlDataSource>());

app.MapGet("/health", () => Results.Ok(new { status = "ok" }));

app.MapPost("/api/auth/register", async (RegisterRequest request, NpgsqlDataSource db, IConfiguration config) =>
{
    var restaurantName = request.RestaurantName?.Trim();
    var username = AccountIdentity.NormalizeUsername(request.Username);
    if (string.IsNullOrWhiteSpace(restaurantName) || restaurantName.Length > 120)
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["restaurantName"] = ["Enter a restaurant name of 1–120 characters."] });
    if (!AccountIdentity.IsValidUsername(username))
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["username"] = ["Username must be 3–80 characters and use only letters, numbers, dots, dashes, or underscores."] });
    if (string.IsNullOrEmpty(request.Password) || request.Password.Length < 12 || request.Password.Length > 256)
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["password"] = ["Password must be 12–256 characters."] });

    var restaurantId = Guid.NewGuid();
    var userId = Guid.NewGuid();
    await using var connection = await TenantDatabase.OpenForRestaurantAsync(db, restaurantId);
    await using var transaction = await connection.BeginTransactionAsync();
    await using (var restaurantCommand = new NpgsqlCommand(
        "INSERT INTO restaurants (id, name, floor_plan) VALUES (@id, @name, @plan)",
        connection, transaction))
    {
        restaurantCommand.Parameters.AddWithValue("id", restaurantId);
        restaurantCommand.Parameters.AddWithValue("name", restaurantName);
        restaurantCommand.Parameters.AddWithValue("plan", NpgsqlDbType.Jsonb,
            JsonSerializer.Serialize(FloorPlanDefaults.NewRestaurant(), JsonSerializerOptions.Web));
        await restaurantCommand.ExecuteNonQueryAsync();
    }
    await using var userCommand = new NpgsqlCommand("""
        INSERT INTO app_users (id, restaurant_id, username, password_hash, role)
        VALUES (@id, @restaurant, @username, @hash, 'Administrator')
        """, connection, transaction);
    userCommand.Parameters.AddWithValue("id", userId);
    userCommand.Parameters.AddWithValue("restaurant", restaurantId);
    userCommand.Parameters.AddWithValue("username", username);
    userCommand.Parameters.AddWithValue("hash", PasswordHash.Create(request.Password));
    try
    {
        await userCommand.ExecuteNonQueryAsync();
        await Audit.WriteAsync(connection, transaction, userId, "restaurant.registered", "restaurant", restaurantId);
        await transaction.CommitAsync();
    }
    catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.UniqueViolation)
    {
        return Results.Conflict(new { error = "That username is already registered. Choose another one." });
    }

    var token = AuthToken.Create(userId, username, "Administrator", restaurantId, config["Jwt:Key"]!);
    return Results.Created("/api/auth/login", new LoginResponse(token, username, "Administrator", restaurantName, restaurantId, "Administrator", Permissions.All));
}).AllowAnonymous().RequireRateLimiting("register");

app.MapPost("/api/auth/login", async (LoginRequest request, NpgsqlDataSource db, IConfiguration config) =>
{
    var username = AccountIdentity.NormalizeUsername(request.Username);
    if (string.IsNullOrWhiteSpace(username) || username.Length > 80 ||
        string.IsNullOrEmpty(request.Password) || request.Password.Length > 256)
    {
        return Results.ValidationProblem(new Dictionary<string, string[]>
        {
            ["credentials"] = ["Username and password are required."]
        });
    }

    await using var connection = await TenantDatabase.OpenForLoginAsync(db, username);
    await using var command = new NpgsqlCommand(
        "SELECT u.id, u.username, u.password_hash, u.role, u.restaurant_id, r.name FROM app_users u JOIN restaurants r ON r.id = u.restaurant_id WHERE u.username = @username AND u.is_active",
        connection);
    command.Parameters.AddWithValue("username", username);
    await using var reader = await command.ExecuteReaderAsync();
    if (!await reader.ReadAsync() || !PasswordHash.Verify(request.Password, reader.GetString(2)))
    {
        return Results.Problem(statusCode: StatusCodes.Status401Unauthorized, title: "Invalid username or password.");
    }

    var userId = reader.GetGuid(0);
    var authenticatedUsername = reader.GetString(1);
    var role = reader.GetString(3);
    var restaurantId = reader.GetGuid(4);
    var restaurantName = reader.GetString(5);
    var token = AuthToken.Create(userId, authenticatedUsername, role, restaurantId, config["Jwt:Key"]!);
    await reader.CloseAsync();
    await using var accessConnection = await TenantDatabase.OpenForRestaurantAsync(db, restaurantId);
    var access = await UserAccess.LoadAsync(accessConnection, userId);
    return Results.Ok(new LoginResponse(token, authenticatedUsername, role, restaurantName, restaurantId, access?.RoleName ?? role, access?.Permissions ?? []));
}).AllowAnonymous().RequireRateLimiting("login");

app.MapGet("/api/auth/me", async (ClaimsPrincipal principal, NpgsqlDataSource db) =>
{
    var userId = Guid.Parse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub)!);
    Guid? previewRoleId = Guid.TryParse(principal.FindFirstValue("preview_role_id"), out var preview) ? preview : null;
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    var access = await UserAccess.LoadAsync(connection, userId, previewRoleId);
    return access is null
        ? Results.Unauthorized()
        : Results.Ok(new CurrentAccessResponse(access.Role, access.RoleName, access.Permissions));
}).RequireAuthorization("Orders");

app.MapPost("/api/auth/change-password", async (ChangePasswordRequest request, ClaimsPrincipal principal, NpgsqlDataSource db) =>
{
    if (string.IsNullOrEmpty(request.CurrentPassword) || string.IsNullOrEmpty(request.NewPassword) ||
        request.NewPassword.Length < 12 || request.NewPassword.Length > 256)
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["password"] = ["Enter the current password and a new password of 12–256 characters."] });
    var userId = Guid.Parse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub)!);
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var transaction = await connection.BeginTransactionAsync();
    await using var readCommand = new NpgsqlCommand("SELECT password_hash FROM app_users WHERE id = @id FOR UPDATE", connection, transaction);
    readCommand.Parameters.AddWithValue("id", userId);
    var currentHash = await readCommand.ExecuteScalarAsync() as string;
    if (currentHash is null || !PasswordHash.Verify(request.CurrentPassword, currentHash))
        return Results.Problem(statusCode: StatusCodes.Status400BadRequest, title: "The current password is incorrect.");
    await using var updateCommand = new NpgsqlCommand("UPDATE app_users SET password_hash = @hash WHERE id = @id", connection, transaction);
    updateCommand.Parameters.AddWithValue("hash", PasswordHash.Create(request.NewPassword));
    updateCommand.Parameters.AddWithValue("id", userId);
    await updateCommand.ExecuteNonQueryAsync();
    await Audit.WriteAsync(connection, transaction, userId, "user.password_changed", "user", userId);
    await transaction.CommitAsync();
    return Results.NoContent();
}).RequireAuthorization("Orders");

var publicApi = app.MapGroup("/api/public").AllowAnonymous();

publicApi.MapGet("/config", (EmailSettings email) => Results.Ok(new { emailEnabled = email.Enabled }));

publicApi.MapGet("/restaurants", async (NpgsqlDataSource db) =>
{
    await using var connection = await TenantDatabase.OpenForPublicDirectoryAsync(db);
    await using var command = new NpgsqlCommand(
        "SELECT id, name, address FROM restaurants WHERE is_listed_in_directory = true ORDER BY name",
        connection);
    await using var reader = await command.ExecuteReaderAsync();
    var restaurants = new List<PublicRestaurantResponse>();
    while (await reader.ReadAsync())
        restaurants.Add(new PublicRestaurantResponse(reader.GetGuid(0), reader.GetString(1), reader.GetString(2)));
    return Results.Ok(restaurants);
}).RequireRateLimiting("public-menu");

publicApi.MapPost("/customer/register", async (
    CustomerRegisterRequest request,
    NpgsqlDataSource db,
    IConfiguration config) =>
{
    var email = CustomerAccountRules.NormalizeEmail(request.Email);
    var name = request.Name?.Trim() ?? "";
    var phone = CustomerContactRules.NormalizePhone(request.Phone);
    var city = CustomerSearchAreaRules.Normalize(request.City);
    var department = CustomerSearchAreaRules.Normalize(request.Department);
    var country = CustomerSearchAreaRules.Normalize(request.Country);
    var password = request.Password ?? "";
    if (!CustomerAccountRules.IsValidEmail(email) ||
        string.IsNullOrWhiteSpace(name) || name.Length > 120 ||
        !CustomerContactRules.IsValidPhone(request.Phone) ||
        !CustomerSearchAreaRules.IsValid(city, department, country) ||
        !CustomerAccountRules.IsValidPassword(password))
    {
        return Results.ValidationProblem(new Dictionary<string, string[]>
        {
            ["account"] = ["Indica un correo válido, nombre, teléfono, ciudad, país y contraseña de entre 12 y 256 caracteres. El departamento o estado es opcional."]
        });
    }

    await using var connection = await TenantDatabase.OpenForCustomerAuthAsync(db);
    var accountId = Guid.NewGuid();
    await using (var accountCommand = new NpgsqlCommand("""
        INSERT INTO customer_identities (id, email, password_hash, name, phone, city, department, country)
        VALUES (@id, @email, @hash, @name, @phone, @city, @department, @country)
        """, connection))
    {
        accountCommand.Parameters.AddWithValue("id", accountId);
        accountCommand.Parameters.AddWithValue("email", email);
        accountCommand.Parameters.AddWithValue("hash", PasswordHash.Create(password));
        accountCommand.Parameters.AddWithValue("name", name);
        accountCommand.Parameters.AddWithValue("phone", phone);
        accountCommand.Parameters.AddWithValue("city", city);
        accountCommand.Parameters.AddWithValue("department", department);
        accountCommand.Parameters.AddWithValue("country", country);
        try
        {
            await accountCommand.ExecuteNonQueryAsync();
        }
        catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.UniqueViolation)
        {
            return Results.Conflict(new { error = "Ya existe una cuenta de cliente con ese correo." });
        }
    }

    var token = AuthToken.CreateCustomer(accountId, email, config["Jwt:Key"]!);
    return Results.Created("/api/public/customer/login",
        new CustomerLoginResponse(token, accountId, email, name, phone, city, country, department));
}).RequireRateLimiting("customer-register");

publicApi.MapPost("/customer/login", async (
    CustomerLoginRequest request,
    NpgsqlDataSource db,
    IConfiguration config) =>
{
    var email = CustomerAccountRules.NormalizeEmail(request.Email);
    if (!CustomerAccountRules.IsValidEmail(email) ||
        string.IsNullOrEmpty(request.Password) || request.Password.Length > 256)
        return Results.Problem(statusCode: StatusCodes.Status401Unauthorized, title: "El correo o la contraseña no son correctos.");

    await using var connection = await TenantDatabase.OpenForCustomerAuthAsync(db);
    await using var command = new NpgsqlCommand("""
        SELECT id, email, password_hash, name, phone, city, department, country
        FROM customer_identities
        WHERE lower(email) = lower(@email)
        """, connection);
    command.Parameters.AddWithValue("email", email);
    await using var reader = await command.ExecuteReaderAsync();
    if (!await reader.ReadAsync() || !PasswordHash.Verify(request.Password, reader.GetString(2)))
        return Results.Problem(statusCode: StatusCodes.Status401Unauthorized, title: "El correo o la contraseña no son correctos.");

    var accountId = reader.GetGuid(0);
    var authenticatedEmail = reader.GetString(1);
    var name = reader.GetString(3);
    var phone = reader.GetString(4);
    var city = reader.IsDBNull(5) ? null : reader.GetString(5);
    var department = reader.IsDBNull(6) ? null : reader.GetString(6);
    var country = reader.IsDBNull(7) ? null : reader.GetString(7);
    await reader.CloseAsync();
    var token = AuthToken.CreateCustomer(accountId, authenticatedEmail, config["Jwt:Key"]!);
    return Results.Ok(new CustomerLoginResponse(token, accountId, authenticatedEmail, name, phone, city, country, department));
}).RequireRateLimiting("login");

publicApi.MapGet("/{restaurantId:guid}/menu", async (Guid restaurantId, NpgsqlDataSource db) =>
{
    await using var connection = await TenantDatabase.OpenForRestaurantAsync(db, restaurantId);
    await using (var restaurantCommand = new NpgsqlCommand("SELECT name, address, latitude, longitude FROM restaurants", connection))
    {
        await using var restaurantReader = await restaurantCommand.ExecuteReaderAsync();
        if (!await restaurantReader.ReadAsync())
            return Results.NotFound();
        var restaurantName = restaurantReader.GetString(0);
        var restaurantAddress = restaurantReader.GetString(1);
        var restaurantLatitude = restaurantReader.IsDBNull(2) ? (double?)null : restaurantReader.GetDouble(2);
        var restaurantLongitude = restaurantReader.IsDBNull(3) ? (double?)null : restaurantReader.GetDouble(3);
        await restaurantReader.CloseAsync();

        await using var menuCommand = new NpgsqlCommand("""
            SELECT c.id, c.name, c.sort_order,
                   i.id, i.name, i.description, i.price, i.image_url
            FROM menu_categories c
            LEFT JOIN menu_items i ON i.category_id = c.id AND i.is_available = true
            ORDER BY c.sort_order, c.name, i.name
            """, connection);
        await using var reader = await menuCommand.ExecuteReaderAsync();
        var categories = new Dictionary<Guid, CategoryResponse>();
        while (await reader.ReadAsync())
        {
            var id = reader.GetGuid(0);
            if (!categories.TryGetValue(id, out var category))
            {
                category = new CategoryResponse(id, reader.GetString(1), reader.GetInt32(2), []);
                categories.Add(id, category);
            }
            if (!reader.IsDBNull(3))
                category.Items.Add(new MenuItemResponse(
                    reader.GetGuid(3), reader.GetString(4), reader.GetString(5),
                    reader.GetDecimal(6), reader.IsDBNull(7) ? null : reader.GetString(7), true));
        }
        return Results.Ok(new PublicMenuResponse(
            restaurantName, restaurantAddress, categories.Values.ToList(), restaurantLatitude, restaurantLongitude));
    }
}).RequireRateLimiting("public-menu");

publicApi.MapGet("/{restaurantId:guid}/floor-plan", async (
    Guid restaurantId,
    HttpRequest httpRequest,
    ClaimsPrincipal principal,
    NpgsqlDataSource db) =>
{
    await using var connection = await TenantDatabase.OpenForRestaurantAsync(db, restaurantId);
    await using var restaurantCommand = new NpgsqlCommand(
        "SELECT floor_plan FROM restaurants", connection);
    await using var restaurantReader = await restaurantCommand.ExecuteReaderAsync();
    if (!await restaurantReader.ReadAsync())
        return Results.NotFound();
    var plan = JsonSerializer.Deserialize<FloorPlanDocument>(
        restaurantReader.GetString(0), JsonSerializerOptions.Web) ?? new FloorPlanDocument([]);
    await restaurantReader.CloseAsync();

    DateTimeOffset? requestedAt = null;
    if (httpRequest.Query.TryGetValue("requestedAt", out var requestedAtValues) &&
        DateTimeOffset.TryParse(requestedAtValues.ToString(), out var parsedRequestedAt))
        requestedAt = parsedRequestedAt.ToUniversalTime();

    await using var tableCommand = new NpgsqlCommand("""
        SELECT t.id, t.name, t.seats, t.layout_x, t.layout_y, t.layout_shape, t.layout_room_id,
               (t.manually_occupied OR EXISTS(
                   SELECT 1 FROM orders o
                   WHERE o.table_id = t.id
                     AND o.status <> 'Completed'
                     AND o.status <> 'Cancelled'
               )),
               CASE WHEN @requested_at IS NULL THEN false ELSE EXISTS(
                   SELECT 1 FROM customer_reservations r
                   WHERE r.table_id = t.id
                     AND r.status = 'Confirmed'
                     AND r.requested_at + interval '1 hour' >= @requested_at - interval '1 hour'
                     AND r.requested_at - interval '1 hour' <= @requested_at + interval '1 hour'
               ) END,
               EXISTS(
                   SELECT 1 FROM reservation_table_locks l
                   WHERE l.table_id = t.id AND l.expires_at > now()
                     AND l.owner_key <> @owner
                     AND @requested_at IS NOT NULL
                     AND l.requested_at + interval '1 hour' >= @requested_at - interval '1 hour'
                     AND l.requested_at - interval '1 hour' <= @requested_at + interval '1 hour'
               )
        FROM dining_tables t
        WHERE t.is_active = true AND t.layout_visible = true
        ORDER BY t.name
        """, connection);
    tableCommand.Parameters.Add(new NpgsqlParameter("requested_at", NpgsqlDbType.TimestampTz)
    {
        Value = (object?)requestedAt ?? DBNull.Value
    });
    var ownerKey = principal.FindFirstValue(JwtRegisteredClaimNames.Sub) ?? "";
    tableCommand.Parameters.AddWithValue("owner", ownerKey);
    await using var tableReader = await tableCommand.ExecuteReaderAsync();
    var tables = new List<PublicTableResponse>();
    while (await tableReader.ReadAsync())
    {
        tables.Add(new PublicTableResponse(
            tableReader.GetGuid(0),
            tableReader.GetString(1),
            tableReader.GetInt32(2),
            tableReader.IsDBNull(3) ? null : tableReader.GetInt32(3),
            tableReader.IsDBNull(4) ? null : tableReader.GetInt32(4),
            tableReader.GetString(5),
            tableReader.IsDBNull(6) ? null : tableReader.GetGuid(6),
            tableReader.GetBoolean(7),
            tableReader.GetBoolean(8),
            tableReader.GetBoolean(9)));
    }

    return Results.Ok(new PublicFloorPlanResponse(plan.Objects ?? [], tables));
}).RequireRateLimiting("public-menu");

publicApi.MapPost("/{restaurantId:guid}/tables/{id:guid}/reservation-lock", async (
    Guid restaurantId,
    Guid id,
    ReservationTableLockRequest request,
    ClaimsPrincipal principal,
    NpgsqlDataSource db,
    IHubContext<PublicReservationHub> publicUpdates,
    IHubContext<RestaurantUpdatesHub> staffUpdates) =>
{
    if (!principal.IsInRole("Customer"))
        return Results.Unauthorized();
    var requestedAt = request.RequestedAt.ToUniversalTime();
    if (requestedAt < DateTimeOffset.UtcNow.AddMinutes(30) ||
        requestedAt > DateTimeOffset.UtcNow.AddDays(180))
    {
        return Results.ValidationProblem(new Dictionary<string, string[]> {
            ["requestedAt"] = ["Elige una fecha desde 30 minutos hasta 6 meses."]
        });
    }
    var ownerKey = principal.FindFirstValue(JwtRegisteredClaimNames.Sub);
    if (!Guid.TryParse(ownerKey, out _))
        return Results.Unauthorized();
    await using var connection = await TenantDatabase.OpenForCustomerAsync(
        db, restaurantId, Guid.Parse(ownerKey));
    var error = await ReservationTableLocks.AcquireAsync(connection, id, requestedAt, ownerKey);
    var acquired = error is null;
    if (acquired)
    {
        await publicUpdates.Clients.Group(TenantGroups.PublicReservations(restaurantId))
            .SendAsync("TableLockChanged", new { id });
        await staffUpdates.Clients.Group(TenantGroups.Workspace(restaurantId))
            .SendAsync("TableLockChanged", new { id });
    }
    return acquired
        ? Results.Ok(new ReservationTableLockResponse(id, 300))
        : Results.Conflict(new ReservationTableLockResponse(id, 0, error));
}).RequireAuthorization();

publicApi.MapPost("/{restaurantId:guid}/tables/{id:guid}/reservation-lock/renew", async (
    Guid restaurantId,
    Guid id,
    ClaimsPrincipal principal,
    NpgsqlDataSource db) =>
{
    if (!principal.IsInRole("Customer"))
        return Results.Unauthorized();
    var ownerKey = principal.FindFirstValue(JwtRegisteredClaimNames.Sub);
    if (!Guid.TryParse(ownerKey, out _))
        return Results.Unauthorized();
    await using var connection = await TenantDatabase.OpenForCustomerAsync(
        db, restaurantId, Guid.Parse(ownerKey));
    var renewed = await ReservationTableLocks.RenewAsync(connection, id, ownerKey);
    return renewed
        ? Results.Ok(new ReservationTableLockResponse(id, 300))
        : Results.Conflict(new ReservationTableLockResponse(id, 0, "La mesa dejó de estar bloqueada para ti."));
}).RequireAuthorization();

publicApi.MapDelete("/{restaurantId:guid}/tables/{id:guid}/reservation-lock", async (
    Guid restaurantId,
    Guid id,
    DateTimeOffset requestedAt,
    ClaimsPrincipal principal,
    NpgsqlDataSource db,
    IHubContext<PublicReservationHub> publicUpdates,
    IHubContext<RestaurantUpdatesHub> staffUpdates) =>
{
    if (!principal.IsInRole("Customer"))
        return Results.Unauthorized();
    var ownerKey = principal.FindFirstValue(JwtRegisteredClaimNames.Sub);
    if (!Guid.TryParse(ownerKey, out _))
        return Results.Unauthorized();
    await using var connection = await TenantDatabase.OpenForCustomerAsync(
        db, restaurantId, Guid.Parse(ownerKey));
    await ReservationTableLocks.ReleaseAsync(connection, id, ownerKey, requestedAt.ToUniversalTime());
    await publicUpdates.Clients.Group(TenantGroups.PublicReservations(restaurantId))
        .SendAsync("TableLockChanged", new { id });
    await staffUpdates.Clients.Group(TenantGroups.Workspace(restaurantId))
        .SendAsync("TableLockChanged", new { id });
    return Results.NoContent();
}).RequireAuthorization();

publicApi.MapPost("/{restaurantId:guid}/orders", async (
    Guid restaurantId,
    PublicOrderRequest request,
    HttpRequest httpRequest,
    ClaimsPrincipal principal,
    NpgsqlDataSource db,
    IHubContext<KitchenHub> kitchen,
    IHubContext<RestaurantUpdatesHub> updates) =>
{
    if (!principal.IsInRole("Customer"))
        return Results.Unauthorized();
    var name = request.Name?.Trim();
    var phone = CustomerContactRules.NormalizePhone(request.Phone);
    var address = request.DeliveryAddress?.Trim() ?? "";
    if (string.IsNullOrWhiteSpace(name) || name.Length > 120 ||
        !CustomerContactRules.IsValidPhone(request.Phone) ||
        request.Type is not (OrderType.DineIn or OrderType.Takeaway or OrderType.Delivery) ||
        request.Type == OrderType.Delivery &&
        (address.Length is < 5 or > 300 || request.DeliveryLatitude is null || request.DeliveryLongitude is null) ||
        !GeoCoordinateRules.IsValidPair(request.DeliveryLatitude, request.DeliveryLongitude) ||
        request.Items is null || request.Items.Count is < 1 or > 100 ||
        request.Items.Any(item => item is null || item.Quantity is < 1 or > 1000 || item.Notes?.Length > 300))
    {
        return Results.ValidationProblem(new Dictionary<string, string[]>
        {
            ["order"] = ["Indica nombre y teléfono válidos, el tipo de entrega, y entre 1 y 100 productos. Para domicilio, agrega una dirección de entre 5 y 300 caracteres y selecciona un punto válido en el mapa."]
        });
    }
    if (!PublicOrderIdempotency.TryGetSubmissionId(httpRequest, out var submissionId))
        return Results.ValidationProblem(new Dictionary<string, string[]>
        {
            ["Idempotency-Key"] = ["La clave de envío debe ser un identificador válido."]
        });

    await using var connection = await TenantDatabase.OpenForRestaurantAsync(db, restaurantId);
    await using (var restaurantCommand = new NpgsqlCommand("SELECT EXISTS(SELECT 1 FROM restaurants)", connection))
    {
        if (!(bool)(await restaurantCommand.ExecuteScalarAsync())!)
            return Results.NotFound();
    }
    await using var transaction = await connection.BeginTransactionAsync();
    if (submissionId is Guid requestId)
    {
        await PublicOrderIdempotency.LockAsync(connection, transaction, requestId);
        var existingOrder = await PublicOrderIdempotency.FindAsync(connection, transaction, requestId, null);
        if (existingOrder is not null)
        {
            await transaction.CommitAsync();
            return Results.Ok(existingOrder);
        }
    }
    var itemIds = request.Items.Select(item => item.MenuItemId).Distinct().ToArray();
    await using var itemsCommand = new NpgsqlCommand("""
        SELECT id, name, price FROM menu_items WHERE id = ANY(@ids) AND is_available = true
        """, connection, transaction);
    itemsCommand.Parameters.AddWithValue("ids", itemIds);
    await using var itemsReader = await itemsCommand.ExecuteReaderAsync();
    var catalog = new Dictionary<Guid, (string Name, decimal Price)>();
    while (await itemsReader.ReadAsync())
        catalog[itemsReader.GetGuid(0)] = (itemsReader.GetString(1), itemsReader.GetDecimal(2));
    await itemsReader.CloseAsync();
    if (catalog.Count != itemIds.Length)
        return Results.ValidationProblem(new Dictionary<string, string[]>
        {
            ["items"] = ["Uno o más productos ya no están disponibles."]
        });

    var subtotal = request.Items.Sum(item => catalog[item.MenuItemId].Price * item.Quantity);
    if (subtotal > 9_999_999_999.99m)
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["items"] = ["El subtotal supera el máximo permitido."] });

    Guid customerId;
    await using (var customerCommand = new NpgsqlCommand("""
        INSERT INTO customers (id, name, phone)
        VALUES (@id, @name, @phone)
        ON CONFLICT (restaurant_id, phone)
        DO UPDATE SET name = EXCLUDED.name, updated_at = now()
        RETURNING id
        """, connection, transaction))
    {
        customerCommand.Parameters.AddWithValue("id", Guid.NewGuid());
        customerCommand.Parameters.AddWithValue("name", name);
        customerCommand.Parameters.AddWithValue("phone", phone);
        customerId = (Guid)(await customerCommand.ExecuteScalarAsync())!;
    }

    var orderId = Guid.NewGuid();
    long orderNumber;
    await using (var orderCommand = new NpgsqlCommand("""
        INSERT INTO orders (id, order_type, table_id, status, subtotal, discount_amount, total,
            created_by, customer_id, customer_name, customer_phone, fulfillment_details, public_submission_id,
            delivery_latitude, delivery_longitude)
        VALUES (@id, @type, NULL, 'Pending', @subtotal, 0, @subtotal,
            NULL, @customer, @name, @phone, @details, @submission, @delivery_latitude, @delivery_longitude)
        RETURNING order_number
        """, connection, transaction))
    {
        orderCommand.Parameters.AddWithValue("id", orderId);
        orderCommand.Parameters.AddWithValue("type", request.Type.ToString());
        orderCommand.Parameters.AddWithValue("subtotal", subtotal);
        orderCommand.Parameters.AddWithValue("customer", customerId);
        orderCommand.Parameters.AddWithValue("name", name);
        orderCommand.Parameters.AddWithValue("phone", phone);
        orderCommand.Parameters.AddWithValue("details", address);
        orderCommand.Parameters.Add(new NpgsqlParameter("submission", NpgsqlDbType.Uuid) { Value = (object?)submissionId ?? DBNull.Value });
        orderCommand.Parameters.Add(new NpgsqlParameter("delivery_latitude", NpgsqlDbType.Double) { Value = (object?)request.DeliveryLatitude ?? DBNull.Value });
        orderCommand.Parameters.Add(new NpgsqlParameter("delivery_longitude", NpgsqlDbType.Double) { Value = (object?)request.DeliveryLongitude ?? DBNull.Value });
        orderNumber = Convert.ToInt64(await orderCommand.ExecuteScalarAsync());
    }

    foreach (var item in request.Items)
    {
        var catalogItem = catalog[item.MenuItemId];
        await using var lineCommand = new NpgsqlCommand("""
            INSERT INTO order_items (id, order_id, menu_item_id, item_name, quantity, unit_price, notes)
            VALUES (@id, @order, @menu_item, @name, @quantity, @price, @notes)
            """, connection, transaction);
        lineCommand.Parameters.AddWithValue("id", Guid.NewGuid());
        lineCommand.Parameters.AddWithValue("order", orderId);
        lineCommand.Parameters.AddWithValue("menu_item", item.MenuItemId);
        lineCommand.Parameters.AddWithValue("name", catalogItem.Name);
        lineCommand.Parameters.AddWithValue("quantity", item.Quantity);
        lineCommand.Parameters.AddWithValue("price", catalogItem.Price);
        lineCommand.Parameters.AddWithValue("notes", item.Notes?.Trim() ?? "");
        await lineCommand.ExecuteNonQueryAsync();
    }

    var response = new OrderResponse(
        orderId, orderNumber, request.Type, null, OrderStatus.Pending, subtotal, 0, subtotal,
        DateTimeOffset.UtcNow,
        request.Items.Select(item => new OrderLineResponse(
            item.MenuItemId, catalog[item.MenuItemId].Name, item.Quantity,
            catalog[item.MenuItemId].Price, item.Notes?.Trim() ?? "")).ToList(),
        name, phone, address, DeliveryLatitude: request.DeliveryLatitude, DeliveryLongitude: request.DeliveryLongitude);
    await transaction.CommitAsync();
    await kitchen.Clients.Group(TenantGroups.Kitchen(restaurantId)).SendAsync("OrderCreated", response);
    await updates.Clients.Group(TenantGroups.Workspace(restaurantId)).SendAsync("OrdersChanged");
    return Results.Ok(response);
}).RequireRateLimiting("public-order");

publicApi.MapPost("/{restaurantId:guid}/reservations", async (
    Guid restaurantId,
    CustomerReservationRequest request,
    ClaimsPrincipal principal,
    NpgsqlDataSource db,
    EmailQueue emails,
    IHubContext<RestaurantUpdatesHub> updates,
    IHubContext<PublicReservationHub> publicUpdates) =>
{
    var requestedAt = request.RequestedAt.ToUniversalTime();
    var name = request.Name?.Trim() ?? "";
    var phone = CustomerContactRules.NormalizePhone(request.Phone);
    if (!ContactEmailRules.TryNormalize(request.Email, out var contactEmail))
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["email"] = ["Escribe un correo electrónico válido."] });
    Guid? customerIdentityId = null;
    if (principal.IsInRole("Customer") &&
        Guid.TryParse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub), out var identityId))
    {
        customerIdentityId = identityId;
    }
    if (!customerIdentityId.HasValue)
        return Results.Unauthorized();

    if (request.PartySize is < 1 or > 20 ||
        requestedAt < DateTimeOffset.UtcNow.AddMinutes(30) ||
        requestedAt > DateTimeOffset.UtcNow.AddDays(180) ||
        request.Notes?.Length > 500 ||
        (!customerIdentityId.HasValue &&
         (string.IsNullOrWhiteSpace(name) || name.Length > 120 || !CustomerContactRules.IsValidPhone(request.Phone))))
    {
        return Results.ValidationProblem(new Dictionary<string, string[]>
        {
            ["reservation"] = ["Elige una fecha desde 30 minutos hasta 6 meses, indica entre 1 y 20 personas y proporciona datos de contacto válidos."]
        });
    }

    await using var connection = customerIdentityId is Guid customerId
        ? await TenantDatabase.OpenForCustomerAsync(db, restaurantId, customerId)
        : await TenantDatabase.OpenForRestaurantAsync(db, restaurantId);
    if (customerIdentityId is not null)
    {
        await using var customerCommand = new NpgsqlCommand(
            "SELECT name, phone, email FROM customer_identities WHERE id = @id", connection);
        customerCommand.Parameters.AddWithValue("id", customerIdentityId.Value);
        await using var reader = await customerCommand.ExecuteReaderAsync();
        if (!await reader.ReadAsync())
            return Results.Unauthorized();
        name = reader.GetString(0);
        phone = reader.GetString(1);
        contactEmail = reader.IsDBNull(2) ? null : reader.GetString(2);
    }

    if (request.TableId is Guid tableId)
    {
        switch (await ReservationTables.CheckAsync(connection, null, tableId, requestedAt, request.PartySize, lockRow: false))
        {
            case TableReservationCheck.NotFound:
                return Results.ValidationProblem(new Dictionary<string, string[]> {
                    ["tableId"] = ["La mesa seleccionada no está disponible."]
                });
            case TableReservationCheck.OverCapacity:
                return Results.ValidationProblem(new Dictionary<string, string[]> {
                    ["tableId"] = ["La mesa seleccionada no tiene capacidad para todas las personas."]
                });
            case TableReservationCheck.Busy:
                return Results.ValidationProblem(new Dictionary<string, string[]> {
                    ["tableId"] = ["La mesa seleccionada ya está ocupada o reservada en ese horario."]
                });
        }
    }

    await using var transaction = await connection.BeginTransactionAsync();
    if (await ReservationDuplicates.ExistsAsync(
        connection, transaction, customerIdentityId, phone, requestedAt, request.TableId))
    {
        return Results.ValidationProblem(new Dictionary<string, string[]>
        {
            ["reservation"] = ["Ya existe una reserva igual para esta fecha, mesa y cliente."]
        });
    }
    if (request.TableId is Guid reservedTableId)
    {
        switch (await ReservationTables.CheckAsync(connection, transaction, reservedTableId, requestedAt, request.PartySize, lockRow: true))
        {
            case TableReservationCheck.NotFound:
                return Results.ValidationProblem(new Dictionary<string, string[]> {
                    ["tableId"] = ["La mesa seleccionada ya no está disponible."]
                });
            case TableReservationCheck.OverCapacity:
                return Results.ValidationProblem(new Dictionary<string, string[]> {
                    ["tableId"] = ["La mesa seleccionada no tiene capacidad para todas las personas."]
                });
            case TableReservationCheck.Busy:
                return Results.ValidationProblem(new Dictionary<string, string[]> {
                    ["tableId"] = ["La mesa seleccionada acaba de ser ocupada o reservada en ese horario."]
                });
        }
        if (await ReservationTableLocks.HasOtherActiveLockAsync(
            connection, reservedTableId, requestedAt, customerIdentityId!.Value.ToString(), transaction))
        {
            return Results.ValidationProblem(new Dictionary<string, string[]> {
                ["tableId"] = ["Otro cliente está seleccionando esta mesa para un horario que se cruza con el elegido."]
            });
        }
    }

    await using var reservationCommand = new NpgsqlCommand("""
        INSERT INTO customer_reservations
            (id, customer_identity_id, customer_name, customer_phone, requested_at, party_size, notes, table_id, status, contact_email, time_zone)
        VALUES (@id, @identity, @name, @phone, @requested_at, @party_size, @notes, @table, 'Confirmed', @email, @zone)
        RETURNING created_at
        """, connection, transaction);
    var reservationId = Guid.NewGuid();
    reservationCommand.Parameters.AddWithValue("id", reservationId);
    reservationCommand.Parameters.AddWithValue("identity", (object?)customerIdentityId ?? DBNull.Value);
    reservationCommand.Parameters.AddWithValue("name", name);
    reservationCommand.Parameters.AddWithValue("phone", phone);
    reservationCommand.Parameters.AddWithValue("requested_at", requestedAt);
    reservationCommand.Parameters.AddWithValue("party_size", request.PartySize);
    reservationCommand.Parameters.AddWithValue("notes", request.Notes?.Trim() ?? "");
    reservationCommand.Parameters.AddWithValue("table", (object?)request.TableId ?? DBNull.Value);
    reservationCommand.Parameters.AddWithValue("email", NpgsqlDbType.Text, (object?)contactEmail ?? DBNull.Value);
    reservationCommand.Parameters.AddWithValue("zone", NpgsqlDbType.Text, (object?)ReservationEmails.ValidZoneId(request.TimeZone) ?? DBNull.Value);
    var createdAtValue = await reservationCommand.ExecuteScalarAsync();
    var createdAt = createdAtValue switch
    {
        DateTimeOffset offset => offset,
        DateTime dateTime => new DateTimeOffset(DateTime.SpecifyKind(dateTime, DateTimeKind.Utc)),
        _ => throw new InvalidOperationException("Could not read the reservation creation time.")
    };
    if (customerIdentityId is Guid accountId)
    {
        await using var restaurantLink = new NpgsqlCommand("""
            INSERT INTO customer_identity_restaurants (customer_identity_id, restaurant_id)
            VALUES (@identity, @restaurant)
            ON CONFLICT DO NOTHING
            """, connection, transaction);
        restaurantLink.Parameters.AddWithValue("identity", accountId);
        restaurantLink.Parameters.AddWithValue("restaurant", restaurantId);
        await restaurantLink.ExecuteNonQueryAsync();
    }
    if (request.TableId is Guid completedTableId && customerIdentityId is Guid completedOwnerId)
    {
        await ReservationTableLocks.ReleaseAsync(connection, completedTableId, completedOwnerId.ToString(), transaction: transaction);
    }
    await transaction.CommitAsync();
    var response = new CustomerReservationResponse(
        reservationId, restaurantId, customerIdentityId, name, phone, requestedAt, request.PartySize,
        request.Notes?.Trim() ?? "", "Confirmed", createdAt, request.TableId, null, ContactEmail: contactEmail);
    await ReservationEmails.NotifyAsync(connection, reservationId, "Confirmed", emails);
    await updates.Clients.Group(TenantGroups.Workspace(restaurantId)).SendAsync("ReservationsChanged");
    if (request.TableId is Guid changedTableId)
    {
        await updates.Clients.Group(TenantGroups.Workspace(restaurantId)).SendAsync("TableChanged", new { id = changedTableId });
        await publicUpdates.Clients.Group(TenantGroups.PublicReservations(restaurantId))
            .SendAsync("TableLockChanged", new { id = changedTableId });
    }
    return Results.Created($"/api/public/{restaurantId}/reservations/{reservationId}", response);
}).RequireRateLimiting("public-order");

var api = app.MapGroup("/api").RequireAuthorization();

api.MapGet("/restaurant/directory", async (ClaimsPrincipal principal, NpgsqlDataSource db) =>
{
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var command = new NpgsqlCommand(
        "SELECT is_listed_in_directory FROM restaurants", connection);
    return Results.Ok(new DirectoryVisibilityResponse((bool)(await command.ExecuteScalarAsync())!));
}).RequireAuthorization("AdministratorOnly");

api.MapGet("/restaurant/profile", async (ClaimsPrincipal principal, NpgsqlDataSource db) =>
{
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var command = new NpgsqlCommand(
        "SELECT name, address, latitude, longitude FROM restaurants", connection);
    await using var reader = await command.ExecuteReaderAsync();
    if (!await reader.ReadAsync())
        return Results.NotFound();
    return Results.Ok(new RestaurantProfileResponse(
        reader.GetString(0), reader.GetString(1),
        reader.IsDBNull(2) ? null : reader.GetDouble(2),
        reader.IsDBNull(3) ? null : reader.GetDouble(3)));
}).RequireAuthorization("AdministratorOnly");

api.MapPut("/restaurant/profile", async (
    RestaurantProfileRequest request,
    ClaimsPrincipal principal,
    NpgsqlDataSource db) =>
{
    var address = request.Address?.Trim() ?? "";
    if (address.Length > 300)
        return Results.ValidationProblem(new Dictionary<string, string[]> {
            ["address"] = ["La dirección no puede tener mas de 300 caracteres."]
        });
    if (!GeoCoordinateRules.IsValidPair(request.Latitude, request.Longitude))
        return Results.ValidationProblem(new Dictionary<string, string[]> {
            ["location"] = ["Selecciona un punto válido en el mapa."]
        });
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var command = new NpgsqlCommand(
        "UPDATE restaurants SET address = @address, latitude = @latitude, longitude = @longitude", connection);
    command.Parameters.AddWithValue("address", address);
    command.Parameters.Add(new NpgsqlParameter("latitude", NpgsqlDbType.Double) { Value = (object?)request.Latitude ?? DBNull.Value });
    command.Parameters.Add(new NpgsqlParameter("longitude", NpgsqlDbType.Double) { Value = (object?)request.Longitude ?? DBNull.Value });
    await command.ExecuteNonQueryAsync();
    await using var nameCommand = new NpgsqlCommand("SELECT name FROM restaurants", connection);
    var name = (string)(await nameCommand.ExecuteScalarAsync())!;
    return Results.Ok(new RestaurantProfileResponse(name, address, request.Latitude, request.Longitude));
}).RequireAuthorization("AdministratorOnly");

api.MapPut("/restaurant/directory", async (
    DirectoryVisibilityRequest request,
    ClaimsPrincipal principal,
    NpgsqlDataSource db) =>
{
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var command = new NpgsqlCommand(
        "UPDATE restaurants SET is_listed_in_directory = @listed", connection);
    command.Parameters.AddWithValue("listed", request.IsListed);
    await command.ExecuteNonQueryAsync();
    return Results.Ok(new DirectoryVisibilityResponse(request.IsListed));
}).RequireAuthorization("AdministratorOnly");

api.MapGet("/reservations", async (ClaimsPrincipal principal, NpgsqlDataSource db) =>
{
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var command = new NpgsqlCommand("""
        SELECT r.id, r.customer_identity_id, r.customer_name, r.customer_phone, r.requested_at,
               r.party_size, r.notes, r.status, r.created_at, r.table_id, t.name, r.contact_email
        FROM customer_reservations r
        LEFT JOIN dining_tables t ON t.id = r.table_id
        ORDER BY CASE r.status WHEN 'Pending' THEN 0 ELSE 1 END, r.requested_at
        LIMIT 200
        """, connection);
    await using var reader = await command.ExecuteReaderAsync();
    var reservations = new List<CustomerReservationResponse>();
    while (await reader.ReadAsync())
        reservations.Add(new CustomerReservationResponse(
            reader.GetGuid(0), Guid.Parse(principal.FindFirstValue("restaurant_id")!), reader.IsDBNull(1) ? null : reader.GetGuid(1),
            reader.GetString(2), reader.GetString(3), reader.GetFieldValue<DateTimeOffset>(4),
            reader.GetInt32(5), reader.GetString(6), reader.GetString(7),
            reader.GetFieldValue<DateTimeOffset>(8),
            reader.IsDBNull(9) ? null : reader.GetGuid(9),
            reader.IsDBNull(10) ? null : reader.GetString(10),
            ContactEmail: reader.IsDBNull(11) ? null : reader.GetString(11)));
    return Results.Ok(reservations);
}).RequireAuthorization("ReservationsManage");

api.MapPatch("/reservations/{id:guid}/status", async (
    Guid id,
    CustomerReservationStatusRequest request,
    ClaimsPrincipal principal,
    NpgsqlDataSource db,
    EmailQueue emails,
    IHubContext<RestaurantUpdatesHub> updates,
    IHubContext<PublicReservationHub> publicUpdates) =>
{
    if (request.Status is not ("Confirmed" or "Declined"))
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["status"] = ["Selecciona confirmar o rechazar la solicitud."] });
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    string? previousStatus;
    Guid? tableId;
    await using (var current = new NpgsqlCommand(
        "SELECT status, table_id FROM customer_reservations WHERE id = @id", connection))
    {
        current.Parameters.AddWithValue("id", id);
        await using var reader = await current.ExecuteReaderAsync();
        if (await reader.ReadAsync())
        {
            previousStatus = reader.GetString(0);
            tableId = reader.IsDBNull(1) ? null : reader.GetGuid(1);
        }
        else
        {
            previousStatus = null;
            tableId = null;
        }
    }
    if (previousStatus is null)
        return Results.NotFound();
    await using var command = new NpgsqlCommand(
        "UPDATE customer_reservations SET status = @status WHERE id = @id",
        connection);
    command.Parameters.AddWithValue("status", request.Status);
    command.Parameters.AddWithValue("id", id);
    await command.ExecuteNonQueryAsync();
    if (previousStatus != request.Status)
    {
        await ReservationEmails.NotifyAsync(connection, id, request.Status, emails);
        if (tableId is Guid changedTableId)
            await publicUpdates.Clients.Group(TenantGroups.PublicReservations(principal))
                .SendAsync("TableLockChanged", new { id = changedTableId });
    }
    await updates.Clients.Group(TenantGroups.Workspace(principal)).SendAsync("ReservationsChanged");
    return Results.NoContent();
}).RequireAuthorization("ReservationsManage");

api.MapGet("/tables/{id:guid}/reservations", async (Guid id, ClaimsPrincipal principal, NpgsqlDataSource db) =>
{
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var command = new NpgsqlCommand("""
        SELECT r.id, r.customer_identity_id, r.customer_name, r.customer_phone, r.requested_at,
               r.party_size, r.notes, r.status, r.created_at, r.table_id, t.name, r.source, r.contact_email
        FROM customer_reservations r
        JOIN dining_tables t ON t.id = r.table_id
        WHERE r.table_id = @table_id
        ORDER BY r.requested_at DESC
        LIMIT 100
        """, connection);
    command.Parameters.AddWithValue("table_id", id);
    await using var reader = await command.ExecuteReaderAsync();
    var restaurantId = Guid.Parse(principal.FindFirstValue("restaurant_id")!);
    var reservations = new List<CustomerReservationResponse>();
    while (await reader.ReadAsync())
        reservations.Add(new CustomerReservationResponse(
            reader.GetGuid(0), restaurantId, reader.IsDBNull(1) ? null : reader.GetGuid(1),
            reader.GetString(2), reader.GetString(3), reader.GetFieldValue<DateTimeOffset>(4),
            reader.GetInt32(5), reader.GetString(6), reader.GetString(7),
            reader.GetFieldValue<DateTimeOffset>(8),
            reader.GetGuid(9), reader.GetString(10), null, reader.GetString(11),
            reader.IsDBNull(12) ? null : reader.GetString(12)));
    return Results.Ok(reservations);
}).RequireAuthorization("Reservations");

api.MapPost("/tables/{id:guid}/reservations", async (
    Guid id,
    StaffReservationRequest request,
    ClaimsPrincipal principal,
    NpgsqlDataSource db,
    EmailQueue emails,
    IHubContext<RestaurantUpdatesHub> updates,
    IHubContext<PublicReservationHub> publicUpdates) =>
{
    var requestedAt = request.RequestedAt.ToUniversalTime();
    var name = request.Name?.Trim() ?? "";
    var phone = CustomerContactRules.NormalizePhone(request.Phone);
    var notes = request.Notes?.Trim() ?? "";
    var validationError = StaffReservationRules.Validate(name, request.Phone, request.PartySize, requestedAt, notes, DateTimeOffset.UtcNow);
    if (validationError is not null)
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["reservation"] = [validationError] });
    if (!ContactEmailRules.TryNormalize(request.Email, out var contactEmail))
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["email"] = ["Escribe un correo electrónico válido."] });

    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var transaction = await connection.BeginTransactionAsync();
    if (await ReservationDuplicates.ExistsAsync(connection, transaction, null, phone, requestedAt, id))
    {
        return Results.ValidationProblem(new Dictionary<string, string[]>
        {
            ["reservation"] = ["Ya existe una reserva igual para esta fecha, mesa y cliente."]
        });
    }
    switch (await ReservationTables.CheckAsync(connection, transaction, id, requestedAt, request.PartySize, lockRow: true))
    {
        case TableReservationCheck.NotFound:
            return Results.NotFound();
        case TableReservationCheck.OverCapacity:
            return Results.ValidationProblem(new Dictionary<string, string[]> {
                ["tableId"] = ["La mesa seleccionada no tiene capacidad para todas las personas."]
            });
        case TableReservationCheck.Busy:
            return Results.ValidationProblem(new Dictionary<string, string[]> {
                ["tableId"] = ["La mesa seleccionada ya está ocupada o reservada en ese horario."]
            });
    }
    if (await ReservationTableLocks.HasOtherActiveLockAsync(
        connection, id, requestedAt, principal.FindFirstValue(JwtRegisteredClaimNames.Sub)!, transaction))
    {
        return Results.ValidationProblem(new Dictionary<string, string[]> {
            ["tableId"] = ["Otro usuario está seleccionando esta mesa para un horario que se cruza con el elegido."]
        });
    }

    await using var insert = new NpgsqlCommand("""
        INSERT INTO customer_reservations
            (id, customer_name, customer_phone, requested_at, party_size, notes, table_id, status, source, contact_email, time_zone)
        VALUES (@id, @name, @phone, @requested_at, @party_size, @notes, @table, 'Confirmed', 'Staff', @email, @zone)
        RETURNING created_at
        """, connection, transaction);
    var reservationId = Guid.NewGuid();
    insert.Parameters.AddWithValue("id", reservationId);
    insert.Parameters.AddWithValue("name", name);
    insert.Parameters.AddWithValue("phone", phone);
    insert.Parameters.AddWithValue("requested_at", requestedAt);
    insert.Parameters.AddWithValue("party_size", request.PartySize);
    insert.Parameters.AddWithValue("notes", notes);
    insert.Parameters.AddWithValue("table", id);
    insert.Parameters.AddWithValue("email", NpgsqlDbType.Text, (object?)contactEmail ?? DBNull.Value);
    insert.Parameters.AddWithValue("zone", NpgsqlDbType.Text, (object?)ReservationEmails.ValidZoneId(request.TimeZone) ?? DBNull.Value);
    var createdAt = (await insert.ExecuteScalarAsync()) switch
    {
        DateTimeOffset offset => offset,
        DateTime dateTime => new DateTimeOffset(DateTime.SpecifyKind(dateTime, DateTimeKind.Utc)),
        _ => throw new InvalidOperationException("Could not read the reservation creation time.")
    };
    var ownerKey = principal.FindFirstValue(JwtRegisteredClaimNames.Sub)!;
    await ReservationTableLocks.ReleaseAsync(connection, id, ownerKey, transaction: transaction);
    await transaction.CommitAsync();
    await ReservationEmails.NotifyAsync(connection, reservationId, "Confirmed", emails);

    await updates.Clients.Group(TenantGroups.Workspace(principal)).SendAsync("ReservationsChanged");
    await updates.Clients.Group(TenantGroups.Workspace(principal)).SendAsync("TablesChanged");
    await publicUpdates.Clients.Group(TenantGroups.PublicReservations(principal))
        .SendAsync("TableLockChanged", new { id });
    return Results.Created($"/api/tables/{id}/reservations/{reservationId}", new CustomerReservationResponse(
        reservationId, Guid.Parse(principal.FindFirstValue("restaurant_id")!), null, name, phone, requestedAt,
        request.PartySize, notes, "Confirmed", createdAt, id, null, null, "Staff", contactEmail));
}).RequireAuthorization("Reservations");

api.MapPost("/reservations/{id:guid}/cancel", async (
    Guid id,
    ClaimsPrincipal principal,
    NpgsqlDataSource db,
    EmailQueue emails,
    IHubContext<RestaurantUpdatesHub> updates,
    IHubContext<PublicReservationHub> publicUpdates) =>
{
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var command = new NpgsqlCommand(
        """
        UPDATE customer_reservations
        SET status = 'Cancelled'
        WHERE id = @id
          AND status IN ('Pending', 'Confirmed')
          AND requested_at >= @now
        RETURNING table_id
        """,
        connection);
    command.Parameters.AddWithValue("id", id);
    command.Parameters.AddWithValue("now", DateTimeOffset.UtcNow);
    var changedTable = await command.ExecuteScalarAsync();
    if (changedTable is null)
        return Results.NotFound();
    await ReservationEmails.NotifyAsync(connection, id, "Cancelled", emails);
    await updates.Clients.Group(TenantGroups.Workspace(principal)).SendAsync("ReservationsChanged");
    await updates.Clients.Group(TenantGroups.Workspace(principal)).SendAsync("TablesChanged");
    if (changedTable is Guid tableId)
        await publicUpdates.Clients.Group(TenantGroups.PublicReservations(principal))
            .SendAsync("TableLockChanged", new { id = tableId });
    return Results.NoContent();
}).RequireAuthorization("Reservations");

api.MapPut("/customer/location", async (
    CustomerSearchAreaRequest request,
    ClaimsPrincipal principal,
    NpgsqlDataSource db) =>
{
    var city = CustomerSearchAreaRules.Normalize(request.City);
    var department = CustomerSearchAreaRules.Normalize(request.Department);
    var country = CustomerSearchAreaRules.Normalize(request.Country);
    if (!CustomerSearchAreaRules.IsValid(city, department, country))
        return Results.ValidationProblem(new Dictionary<string, string[]>
        {
            ["location"] = ["Indica una ciudad y un país de hasta 120 caracteres. El departamento o estado es opcional."]
        });

    if (!Guid.TryParse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub), out var accountId))
        return Results.Unauthorized();

    await using var connection = await TenantDatabase.OpenForCustomerIdentityAsync(db, accountId);
    await using var command = new NpgsqlCommand("""
        UPDATE customer_identities
        SET city = @city, department = @department, country = @country
        WHERE id = @id
        RETURNING city, department, country
        """, connection);
    command.Parameters.AddWithValue("id", accountId);
    command.Parameters.AddWithValue("city", city);
    command.Parameters.AddWithValue("department", department);
    command.Parameters.AddWithValue("country", country);
    await using var reader = await command.ExecuteReaderAsync();
    if (!await reader.ReadAsync())
        return Results.NotFound();
    return Results.Ok(new CustomerSearchAreaResponse(reader.GetString(0),
        reader.IsDBNull(1) ? null : reader.GetString(1), reader.GetString(2)));
}).RequireAuthorization("CustomerOnly");

api.MapGet("/customer/orders", async (ClaimsPrincipal principal, NpgsqlDataSource db) =>
{
    var accountId = Guid.Parse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub)!);
    var restaurantIds = new List<Guid>();
    await using (var identityConnection = await TenantDatabase.OpenForCustomerIdentityAsync(db, accountId))
    await using (var restaurantCommand = new NpgsqlCommand("""
        SELECT restaurant_id
        FROM customer_identity_restaurants
        WHERE customer_identity_id = @identity
        ORDER BY created_at DESC
        """, identityConnection))
    {
        restaurantCommand.Parameters.AddWithValue("identity", accountId);
        await using var restaurantReader = await restaurantCommand.ExecuteReaderAsync();
        while (await restaurantReader.ReadAsync())
            restaurantIds.Add(restaurantReader.GetGuid(0));
    }

    var allOrders = new List<OrderResponse>();
    foreach (var restaurantId in restaurantIds)
    {
        await using var connection = await TenantDatabase.OpenForCustomerAsync(db, restaurantId, accountId);
        await using var command = new NpgsqlCommand("""
        SELECT o.id, o.order_number, o.order_type, o.table_id, o.status, o.subtotal,
               o.discount_amount, o.total, o.created_at, o.customer_name, o.customer_phone,
               o.fulfillment_details, o.paid_at IS NOT NULL,
               i.menu_item_id, i.item_name, i.quantity, i.unit_price, i.notes, r.name,
               o.delivery_latitude, o.delivery_longitude, r.latitude, r.longitude
        FROM orders o CROSS JOIN restaurants r
        LEFT JOIN order_items i ON i.order_id = o.id
        WHERE o.customer_identity_id = @account AND r.id = @restaurant
        ORDER BY o.created_at DESC, i.item_name
        """, connection);
        command.Parameters.AddWithValue("account", accountId);
        command.Parameters.AddWithValue("restaurant", restaurantId);
        await using var reader = await command.ExecuteReaderAsync();
        var orders = new Dictionary<Guid, MutableOrderResponse>();
        var restaurantName = "";
        while (await reader.ReadAsync())
        {
            restaurantName = reader.GetString(18);
            var id = reader.GetGuid(0);
            if (!orders.TryGetValue(id, out var order))
            {
                order = new MutableOrderResponse(
                    id, reader.GetInt64(1), Enum.Parse<OrderType>(reader.GetString(2)),
                    reader.IsDBNull(3) ? null : reader.GetGuid(3),
                    Enum.Parse<OrderStatus>(reader.GetString(4)), reader.GetDecimal(5),
                    reader.GetDecimal(6), reader.GetDecimal(7), reader.GetFieldValue<DateTimeOffset>(8), [],
                    reader.IsDBNull(9) ? null : reader.GetString(9),
                    reader.IsDBNull(10) ? null : reader.GetString(10),
                    reader.GetString(11), reader.GetBoolean(12),
                    reader.IsDBNull(19) ? null : reader.GetDouble(19),
                    reader.IsDBNull(20) ? null : reader.GetDouble(20),
                    reader.IsDBNull(21) ? null : reader.GetDouble(21),
                    reader.IsDBNull(22) ? null : reader.GetDouble(22));
                orders[id] = order;
            }
            if (!reader.IsDBNull(13))
                order.Items.Add(new OrderLineResponse(
                    reader.GetGuid(13), reader.GetString(14), reader.GetInt32(15),
                    reader.GetDecimal(16), reader.GetString(17)));
        }
        allOrders.AddRange(orders.Values.Select(order => order.ToResponse() with { RestaurantName = restaurantName }));
    }
    return Results.Ok(allOrders.OrderByDescending(order => order.CreatedAt));
}).RequireAuthorization("CustomerOnly");

api.MapGet("/customer/reservations", async (ClaimsPrincipal principal, NpgsqlDataSource db) =>
{
    var accountId = Guid.Parse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub)!);
    var reservations = new List<CustomerReservationResponse>();
    var restaurantIds = new List<Guid>();
    await using (var identityConnection = await TenantDatabase.OpenForCustomerIdentityAsync(db, accountId))
    await using (var restaurantCommand = new NpgsqlCommand("""
        SELECT restaurant_id
        FROM customer_identity_restaurants
        WHERE customer_identity_id = @identity
        """, identityConnection))
    {
        restaurantCommand.Parameters.AddWithValue("identity", accountId);
        await using var reader = await restaurantCommand.ExecuteReaderAsync();
        while (await reader.ReadAsync())
            restaurantIds.Add(reader.GetGuid(0));
    }

    foreach (var restaurantId in restaurantIds)
    {
        await using var connection = await TenantDatabase.OpenForCustomerAsync(db, restaurantId, accountId);
        await using var command = new NpgsqlCommand("""
            SELECT r.id, r.customer_identity_id, r.customer_name, r.customer_phone, r.requested_at,
                   r.party_size, r.notes, r.status, r.created_at, r.table_id, t.name, rest.name
            FROM customer_reservations r
            LEFT JOIN dining_tables t ON t.id = r.table_id
            CROSS JOIN restaurants rest
            WHERE r.customer_identity_id = @identity
              AND r.restaurant_id = @restaurant
              AND rest.id = @restaurant
            ORDER BY r.requested_at DESC
            """, connection);
        command.Parameters.AddWithValue("identity", accountId);
        command.Parameters.AddWithValue("restaurant", restaurantId);
        await using var reader = await command.ExecuteReaderAsync();
        while (await reader.ReadAsync())
            reservations.Add(new CustomerReservationResponse(
                reader.GetGuid(0), restaurantId, reader.IsDBNull(1) ? null : reader.GetGuid(1),
                reader.GetString(2), reader.GetString(3), reader.GetFieldValue<DateTimeOffset>(4),
                reader.GetInt32(5), reader.GetString(6), reader.GetString(7),
                reader.GetFieldValue<DateTimeOffset>(8),
                reader.IsDBNull(9) ? null : reader.GetGuid(9),
                reader.IsDBNull(10) ? null : reader.GetString(10),
                reader.GetString(11)));
    }
    return Results.Ok(reservations.OrderByDescending(reservation => reservation.RequestedAt));
}).RequireAuthorization("CustomerOnly");

app.MapGet("/api/public/{restaurantId:guid}/customer/reservations", async (
    Guid restaurantId,
    ClaimsPrincipal principal,
    NpgsqlDataSource db) =>
{
    var accountId = Guid.Parse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub)!);
    await using var connection = await TenantDatabase.OpenForCustomerAsync(db, restaurantId, accountId);
    await using var command = new NpgsqlCommand("""
        SELECT r.id, r.customer_identity_id, r.customer_name, r.customer_phone, r.requested_at,
               r.party_size, r.notes, r.status, r.created_at, r.table_id, t.name
        FROM customer_reservations r
        LEFT JOIN dining_tables t ON t.id = r.table_id
        WHERE r.customer_identity_id = @identity
          AND r.restaurant_id = @restaurant
        ORDER BY r.requested_at DESC
        """, connection);
    command.Parameters.AddWithValue("identity", accountId);
    command.Parameters.AddWithValue("restaurant", restaurantId);
    await using var reader = await command.ExecuteReaderAsync();
    var reservations = new List<CustomerReservationResponse>();
    while (await reader.ReadAsync())
        reservations.Add(new CustomerReservationResponse(
            reader.GetGuid(0), restaurantId, reader.IsDBNull(1) ? null : reader.GetGuid(1),
            reader.GetString(2), reader.GetString(3), reader.GetFieldValue<DateTimeOffset>(4),
            reader.GetInt32(5), reader.GetString(6), reader.GetString(7),
            reader.GetFieldValue<DateTimeOffset>(8),
            reader.IsDBNull(9) ? null : reader.GetGuid(9),
            reader.IsDBNull(10) ? null : reader.GetString(10)));
    return Results.Ok(reservations);
}).RequireAuthorization("CustomerOnly");

api.MapGet("/customer/restaurants", async (ClaimsPrincipal principal, NpgsqlDataSource db) =>
{
    var accountId = Guid.Parse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub)!);
    var restaurantIds = new List<Guid>();
    await using (var identityConnection = await TenantDatabase.OpenForCustomerIdentityAsync(db, accountId))
    await using (var command = new NpgsqlCommand("""
        SELECT restaurant_id
        FROM customer_identity_restaurants
        WHERE customer_identity_id = @identity
        ORDER BY created_at DESC
        """, identityConnection))
    {
        command.Parameters.AddWithValue("identity", accountId);
        await using var reader = await command.ExecuteReaderAsync();
        while (await reader.ReadAsync())
            restaurantIds.Add(reader.GetGuid(0));
    }

    var restaurants = new List<CustomerRestaurantResponse>();
    foreach (var restaurantId in restaurantIds)
    {
        await using var connection = await TenantDatabase.OpenForCustomerAsync(db, restaurantId, accountId);
        await using var command = new NpgsqlCommand(
            "SELECT name, is_listed_in_directory, address FROM restaurants WHERE id = @id", connection);
        command.Parameters.AddWithValue("id", restaurantId);
        await using var reader = await command.ExecuteReaderAsync();
        if (await reader.ReadAsync())
            restaurants.Add(new CustomerRestaurantResponse(restaurantId, reader.GetString(0), reader.GetBoolean(1), reader.GetString(2)));
    }
    return Results.Ok(restaurants);
}).RequireAuthorization("CustomerOnly");

app.MapPost("/api/public/{restaurantId:guid}/customer/orders", async (
    Guid restaurantId,
    CustomerCreateOrderRequest request,
    HttpRequest httpRequest,
    ClaimsPrincipal principal,
    NpgsqlDataSource db,
    IHubContext<KitchenHub> kitchen,
    IHubContext<RestaurantUpdatesHub> updates) =>
{
    var address = request.DeliveryAddress?.Trim() ?? "";
    if (request.Type is not (OrderType.DineIn or OrderType.Takeaway or OrderType.Delivery) ||
        request.Type == OrderType.Delivery &&
        (address.Length is < 5 or > 300 || request.DeliveryLatitude is null || request.DeliveryLongitude is null) ||
        !GeoCoordinateRules.IsValidPair(request.DeliveryLatitude, request.DeliveryLongitude) ||
        request.Items is null || request.Items.Count is < 1 or > 100 ||
        request.Items.Any(item => item is null || item.Quantity is < 1 or > 1000 || item.Notes?.Length > 300))
    {
        return Results.ValidationProblem(new Dictionary<string, string[]>
        {
            ["order"] = ["El pedido contiene datos incompletos o inválidos. Revisa los productos y la información de entrega, incluida la ubicación marcada en el mapa."]
        });
    }
    if (!PublicOrderIdempotency.TryGetSubmissionId(httpRequest, out var submissionId))
        return Results.ValidationProblem(new Dictionary<string, string[]>
        {
            ["Idempotency-Key"] = ["La clave de envío debe ser un identificador válido."]
        });

    var accountId = Guid.Parse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub)!);
    await using var connection = await TenantDatabase.OpenForCustomerAsync(db, restaurantId, accountId);
    await using var transaction = await connection.BeginTransactionAsync();
    if (submissionId is Guid requestId)
    {
        await PublicOrderIdempotency.LockAsync(connection, transaction, requestId);
        var existingOrder = await PublicOrderIdempotency.FindAsync(connection, transaction, requestId, accountId);
        if (existingOrder is not null)
        {
            await transaction.CommitAsync();
            return Results.Ok(existingOrder);
        }
    }
    Guid customerId;
    string customerName;
    string customerPhone;
    await using (var accountCommand = new NpgsqlCommand("""
        SELECT name, phone
        FROM customer_identities
        WHERE id = @account
        """, connection, transaction))
    {
        accountCommand.Parameters.AddWithValue("account", accountId);
        await using var identityReader = await accountCommand.ExecuteReaderAsync();
        if (!await identityReader.ReadAsync())
            return Results.NotFound();
        customerName = identityReader.GetString(0);
        customerPhone = identityReader.GetString(1);
    }

    await using (var customerCommand = new NpgsqlCommand("""
        INSERT INTO customers (id, name, phone)
        VALUES (@id, @name, @phone)
        ON CONFLICT (restaurant_id, phone)
        DO UPDATE SET name = EXCLUDED.name, updated_at = now()
        RETURNING id
        """, connection, transaction))
    {
        customerCommand.Parameters.AddWithValue("id", Guid.NewGuid());
        customerCommand.Parameters.AddWithValue("name", customerName);
        customerCommand.Parameters.AddWithValue("phone", customerPhone);
        customerId = (Guid)(await customerCommand.ExecuteScalarAsync())!;
    }

    await using var itemsCommand = new NpgsqlCommand("""
        SELECT id, name, price FROM menu_items WHERE id = ANY(@ids) AND is_available = true
        """, connection, transaction);
    itemsCommand.Parameters.AddWithValue("ids", request.Items.Select(item => item.MenuItemId).Distinct().ToArray());
    await using var itemsReader = await itemsCommand.ExecuteReaderAsync();
    var catalog = new Dictionary<Guid, (string Name, decimal Price)>();
    while (await itemsReader.ReadAsync())
        catalog[itemsReader.GetGuid(0)] = (itemsReader.GetString(1), itemsReader.GetDecimal(2));
    await itemsReader.CloseAsync();
    if (catalog.Count != request.Items.Select(item => item.MenuItemId).Distinct().Count())
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["items"] = ["Uno o más productos ya no están disponibles."] });

    var subtotal = request.Items.Sum(item => catalog[item.MenuItemId].Price * item.Quantity);
    if (subtotal > 9_999_999_999.99m)
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["items"] = ["El subtotal supera el máximo permitido."] });
    var orderId = Guid.NewGuid();
    long orderNumber;
    await using (var orderCommand = new NpgsqlCommand("""
        INSERT INTO orders (id, order_type, table_id, status, subtotal, discount_amount, total,
            created_by, customer_id, customer_account_id, customer_identity_id, customer_name, customer_phone, fulfillment_details, public_submission_id,
            delivery_latitude, delivery_longitude)
        VALUES (@id, @type, NULL, 'Pending', @subtotal, 0, @subtotal,
            NULL, @customer, NULL, @account, @name, @phone, @details, @submission, @delivery_latitude, @delivery_longitude)
        RETURNING order_number
        """, connection, transaction))
    {
        orderCommand.Parameters.AddWithValue("id", orderId);
        orderCommand.Parameters.AddWithValue("type", request.Type.ToString());
        orderCommand.Parameters.AddWithValue("subtotal", subtotal);
        orderCommand.Parameters.AddWithValue("customer", customerId);
        orderCommand.Parameters.AddWithValue("account", accountId);
        orderCommand.Parameters.AddWithValue("name", customerName);
        orderCommand.Parameters.AddWithValue("phone", customerPhone);
        orderCommand.Parameters.AddWithValue("details", address);
        orderCommand.Parameters.Add(new NpgsqlParameter("submission", NpgsqlDbType.Uuid) { Value = (object?)submissionId ?? DBNull.Value });
        orderCommand.Parameters.Add(new NpgsqlParameter("delivery_latitude", NpgsqlDbType.Double) { Value = (object?)request.DeliveryLatitude ?? DBNull.Value });
        orderCommand.Parameters.Add(new NpgsqlParameter("delivery_longitude", NpgsqlDbType.Double) { Value = (object?)request.DeliveryLongitude ?? DBNull.Value });
        orderNumber = Convert.ToInt64(await orderCommand.ExecuteScalarAsync());
    }

    foreach (var item in request.Items)
    {
        var catalogItem = catalog[item.MenuItemId];
        await using var lineCommand = new NpgsqlCommand("""
            INSERT INTO order_items (id, order_id, menu_item_id, item_name, quantity, unit_price, notes)
            VALUES (@id, @order, @menu_item, @name, @quantity, @price, @notes)
            """, connection, transaction);
        lineCommand.Parameters.AddWithValue("id", Guid.NewGuid());
        lineCommand.Parameters.AddWithValue("order", orderId);
        lineCommand.Parameters.AddWithValue("menu_item", item.MenuItemId);
        lineCommand.Parameters.AddWithValue("name", catalogItem.Name);
        lineCommand.Parameters.AddWithValue("quantity", item.Quantity);
        lineCommand.Parameters.AddWithValue("price", catalogItem.Price);
        lineCommand.Parameters.AddWithValue("notes", item.Notes?.Trim() ?? "");
        await lineCommand.ExecuteNonQueryAsync();
    }

    await using (var restaurantLink = new NpgsqlCommand("""
        INSERT INTO customer_identity_restaurants (customer_identity_id, restaurant_id)
        VALUES (@identity, @restaurant)
        ON CONFLICT DO NOTHING
        """, connection, transaction))
    {
        restaurantLink.Parameters.AddWithValue("identity", accountId);
        restaurantLink.Parameters.AddWithValue("restaurant", restaurantId);
        await restaurantLink.ExecuteNonQueryAsync();
    }

    var response = new OrderResponse(
        orderId, orderNumber, request.Type, null, OrderStatus.Pending, subtotal, 0, subtotal,
        DateTimeOffset.UtcNow,
        request.Items.Select(item => new OrderLineResponse(
            item.MenuItemId, catalog[item.MenuItemId].Name, item.Quantity,
            catalog[item.MenuItemId].Price, item.Notes?.Trim() ?? "")).ToList(),
        customerName, customerPhone, address, DeliveryLatitude: request.DeliveryLatitude, DeliveryLongitude: request.DeliveryLongitude);
    await transaction.CommitAsync();
    await kitchen.Clients.Group(TenantGroups.Kitchen(principal)).SendAsync("OrderCreated", response);
    await updates.Clients.Group(TenantGroups.Workspace(principal)).SendAsync("OrdersChanged");
    return Results.Ok(response);
}).RequireAuthorization("CustomerOnly").RequireRateLimiting("public-order");

app.MapGet("/api/public/{restaurantId:guid}/customer/orders", async (
    Guid restaurantId,
    ClaimsPrincipal principal,
    NpgsqlDataSource db) =>
{
    var accountId = Guid.Parse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub)!);
    await using var connection = await TenantDatabase.OpenForCustomerAsync(db, restaurantId, accountId);
    await using var command = new NpgsqlCommand("""
        SELECT o.id, o.order_number, o.order_type, o.table_id, o.status, o.subtotal,
               o.discount_amount, o.total, o.created_at, o.customer_name, o.customer_phone,
               o.fulfillment_details, o.paid_at IS NOT NULL,
               i.menu_item_id, i.item_name, i.quantity, i.unit_price, i.notes,
               o.delivery_latitude, o.delivery_longitude, r.latitude, r.longitude
        FROM orders o
        CROSS JOIN restaurants r
        LEFT JOIN order_items i ON i.order_id = o.id
        WHERE o.customer_identity_id = @identity AND o.restaurant_id = @restaurant
          AND r.id = o.restaurant_id
        ORDER BY o.created_at DESC, i.item_name
        """, connection);
    command.Parameters.AddWithValue("identity", accountId);
    command.Parameters.AddWithValue("restaurant", restaurantId);
    await using var reader = await command.ExecuteReaderAsync();
    var orders = new Dictionary<Guid, MutableOrderResponse>();
    while (await reader.ReadAsync())
    {
        var orderId = reader.GetGuid(0);
        if (!orders.TryGetValue(orderId, out var order))
        {
            order = new MutableOrderResponse(
                orderId, reader.GetInt64(1), Enum.Parse<OrderType>(reader.GetString(2)),
                reader.IsDBNull(3) ? null : reader.GetGuid(3),
                Enum.Parse<OrderStatus>(reader.GetString(4)), reader.GetDecimal(5),
                reader.GetDecimal(6), reader.GetDecimal(7), reader.GetFieldValue<DateTimeOffset>(8), [],
                reader.IsDBNull(9) ? null : reader.GetString(9),
                reader.IsDBNull(10) ? null : reader.GetString(10),
                reader.GetString(11), reader.GetBoolean(12),
                reader.IsDBNull(18) ? null : reader.GetDouble(18),
                reader.IsDBNull(19) ? null : reader.GetDouble(19),
                reader.IsDBNull(20) ? null : reader.GetDouble(20),
                reader.IsDBNull(21) ? null : reader.GetDouble(21));
            orders.Add(orderId, order);
        }
        if (!reader.IsDBNull(13))
            order.Items.Add(new OrderLineResponse(
                reader.GetGuid(13), reader.GetString(14), reader.GetInt32(15),
                reader.GetDecimal(16), reader.GetString(17)));
    }

    return Results.Ok(orders.Values.Select(order => order.ToResponse()));
}).RequireAuthorization("CustomerOnly");

api.MapGet("/users", async (ClaimsPrincipal principal, NpgsqlDataSource db) =>
{
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var command = new NpgsqlCommand(
        """
        SELECT u.id, u.username, u.role, u.created_at, u.role_id, r.name, u.is_active
        FROM app_users u LEFT JOIN roles r ON r.id = u.role_id
        ORDER BY u.username
        """,
        connection);
    await using var reader = await command.ExecuteReaderAsync();
    var users = new List<object>();
    while (await reader.ReadAsync())
        users.Add(new
        {
            Id = reader.GetGuid(0), Username = reader.GetString(1), Role = reader.GetString(2),
            CreatedAt = reader.GetFieldValue<DateTimeOffset>(3),
            RoleId = reader.IsDBNull(4) ? (Guid?)null : reader.GetGuid(4),
            RoleName = reader.IsDBNull(5) ? reader.GetString(2) : reader.GetString(5),
            IsActive = reader.GetBoolean(6)
        });
    return Results.Ok(users);
}).RequireAuthorization("AdministratorOnly");

api.MapPost("/users", async (CreateUserRequest request, ClaimsPrincipal principal, NpgsqlDataSource db) =>
{
    var username = AccountIdentity.NormalizeUsername(request.Username);
    if (!AccountIdentity.IsValidUsername(username) ||
        string.IsNullOrEmpty(request.Password) || request.Password.Length < 12 || request.Password.Length > 256)
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["user"] = ["Provide a username (1–80 characters), password (12–256 characters), and a valid role."] });

    var id = Guid.NewGuid();
    var actorId = Guid.Parse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub)!);
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var transaction = await connection.BeginTransactionAsync();
    var assignment = await RoleAssignment.ResolveAsync(connection, transaction, request.Role, request.RoleId);
    if (assignment is null)
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["role"] = ["The selected role does not exist."] });
    var role = assignment.Role;
    await using var command = new NpgsqlCommand(
        "INSERT INTO app_users (id, username, password_hash, role, role_id) VALUES (@id, @username, @hash, @role, @roleId)",
        connection, transaction);
    command.Parameters.AddWithValue("id", id);
    command.Parameters.AddWithValue("username", username);
    command.Parameters.AddWithValue("hash", PasswordHash.Create(request.Password));
    command.Parameters.AddWithValue("role", role);
    command.Parameters.AddWithValue("roleId", NpgsqlDbType.Uuid, (object?)assignment.RoleId ?? DBNull.Value);
    try
    {
        await command.ExecuteNonQueryAsync();
        await Audit.WriteAsync(connection, transaction, actorId, "user.created", "user", id);
        await transaction.CommitAsync();
    }
    catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.UniqueViolation)
    {
        return Results.Conflict(new { error = "A user with that username already exists." });
    }
    return Results.Created($"/api/users/{id}", new { id, username, role });
}).RequireAuthorization("AdministratorOnly");

api.MapPut("/users/{id:guid}/active", async (Guid id, UserActiveRequest request, ClaimsPrincipal principal, NpgsqlDataSource db) =>
{
    var actorId = Guid.Parse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub)!);
    if (id == actorId && !request.IsActive)
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["user"] = ["You cannot deactivate your own account."] });
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var transaction = await connection.BeginTransactionAsync();
    await using var command = new NpgsqlCommand("UPDATE app_users SET is_active = @active WHERE id = @id", connection, transaction);
    command.Parameters.AddWithValue("id", id);
    command.Parameters.AddWithValue("active", request.IsActive);
    if (await command.ExecuteNonQueryAsync() == 0) return Results.NotFound();
    await Audit.WriteAsync(connection, transaction, actorId, request.IsActive ? "user.activated" : "user.deactivated", "user", id);
    await transaction.CommitAsync();
    PermissionCache.Clear();
    return Results.NoContent();
}).RequireAuthorization("AdministratorOnly");

api.MapPut("/users/{id:guid}/password", async (Guid id, ResetPasswordRequest request, ClaimsPrincipal principal, NpgsqlDataSource db) =>
{
    var actorId = Guid.Parse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub)!);
    if (id == actorId)
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["password"] = ["Use the Account page to change your own password."] });
    if (string.IsNullOrEmpty(request.NewPassword) || request.NewPassword.Length < 12 || request.NewPassword.Length > 256)
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["password"] = ["Password must be 12–256 characters."] });
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var transaction = await connection.BeginTransactionAsync();
    await using var command = new NpgsqlCommand("UPDATE app_users SET password_hash = @hash WHERE id = @id", connection, transaction);
    command.Parameters.AddWithValue("id", id);
    command.Parameters.AddWithValue("hash", PasswordHash.Create(request.NewPassword));
    if (await command.ExecuteNonQueryAsync() == 0) return Results.NotFound();
    await Audit.WriteAsync(connection, transaction, actorId, "user.password_reset", "user", id);
    await transaction.CommitAsync();
    return Results.NoContent();
}).RequireAuthorization("AdministratorOnly");

api.MapPut("/users/{id:guid}/role", async (Guid id, RoleChangeRequest request, ClaimsPrincipal principal, NpgsqlDataSource db) =>
{
    var actorId = Guid.Parse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub)!);
    if (id == actorId)
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["role"] = ["You cannot change your own role."] });
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var transaction = await connection.BeginTransactionAsync();
    var assignment = await RoleAssignment.ResolveAsync(connection, transaction, request.Role, request.RoleId);
    if (assignment is null)
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["role"] = ["The selected role does not exist."] });
    await using var command = new NpgsqlCommand("UPDATE app_users SET role = @role, role_id = @roleId WHERE id = @id", connection, transaction);
    command.Parameters.AddWithValue("id", id);
    command.Parameters.AddWithValue("role", assignment.Role);
    command.Parameters.AddWithValue("roleId", NpgsqlDbType.Uuid, (object?)assignment.RoleId ?? DBNull.Value);
    if (await command.ExecuteNonQueryAsync() == 0) return Results.NotFound();
    await Audit.WriteAsync(connection, transaction, actorId, "user.role_changed", "user", id);
    await transaction.CommitAsync();
    PermissionCache.Clear();
    return Results.NoContent();
}).RequireAuthorization("AdministratorOnly");

api.MapGet("/roles", async (ClaimsPrincipal principal, NpgsqlDataSource db) =>
{
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await RoleStore.EnsureSystemRolesAsync(connection);
    await using var command = new NpgsqlCommand("""
        SELECT r.id, r.name, r.system_key, r.permissions,
               (SELECT count(*) FROM app_users u
                WHERE u.role_id = r.id OR (r.system_key IS NOT NULL AND u.role_id IS NULL AND u.role = r.system_key))
        FROM roles r
        ORDER BY CASE r.system_key WHEN 'Administrator' THEN 0 WHEN 'Manager' THEN 1 WHEN 'Cashier' THEN 2 WHEN 'Kitchen' THEN 3 ELSE 4 END, lower(r.name)
        """, connection);
    await using var reader = await command.ExecuteReaderAsync();
    var roles = new List<object>();
    while (await reader.ReadAsync())
    {
        var systemKey = reader.IsDBNull(2) ? null : reader.GetString(2);
        roles.Add(new
        {
            Id = reader.GetGuid(0), Name = reader.GetString(1), SystemKey = systemKey,
            Permissions = systemKey == "Administrator" ? Permissions.All : reader.GetFieldValue<string[]>(3),
            Members = (int)reader.GetInt64(4)
        });
    }
    return Results.Ok(roles);
}).RequireAuthorization("AdministratorOnly");

api.MapPost("/roles", async (RoleRequest request, ClaimsPrincipal principal, NpgsqlDataSource db) =>
{
    var name = request.Name?.Trim() ?? "";
    var permissions = Permissions.Normalize(request.Permissions);
    if (name.Length is < 1 or > 60 || permissions is null || Enum.TryParse<UserRole>(name, true, out _) || name.Equals("Staff", StringComparison.OrdinalIgnoreCase))
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["role"] = ["Enter a role name of 1–60 characters (not a built-in role name) and valid permissions."] });
    var id = Guid.NewGuid();
    var actorId = Guid.Parse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub)!);
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var transaction = await connection.BeginTransactionAsync();
    await using var command = new NpgsqlCommand("INSERT INTO roles (id, name, permissions) VALUES (@id, @name, @permissions)", connection, transaction);
    command.Parameters.AddWithValue("id", id);
    command.Parameters.AddWithValue("name", name);
    command.Parameters.AddWithValue("permissions", NpgsqlDbType.Array | NpgsqlDbType.Text, permissions);
    try
    {
        await command.ExecuteNonQueryAsync();
        await Audit.WriteAsync(connection, transaction, actorId, "role.created", "role", id);
        await transaction.CommitAsync();
    }
    catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.UniqueViolation)
    {
        return Results.Conflict(new { error = "A role with that name already exists." });
    }
    return Results.Created($"/api/roles/{id}", new { id });
}).RequireAuthorization("AdministratorOnly");

api.MapPut("/roles/{id:guid}", async (Guid id, RoleRequest request, ClaimsPrincipal principal, NpgsqlDataSource db) =>
{
    var permissions = Permissions.Normalize(request.Permissions);
    if (permissions is null)
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["role"] = ["Enter valid permissions."] });
    var actorId = Guid.Parse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub)!);
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var transaction = await connection.BeginTransactionAsync();
    string? systemKey;
    await using (var lookup = new NpgsqlCommand("SELECT system_key FROM roles WHERE id = @id FOR UPDATE", connection, transaction))
    {
        lookup.Parameters.AddWithValue("id", id);
        await using var found = await lookup.ExecuteReaderAsync();
        if (!await found.ReadAsync()) return Results.NotFound();
        systemKey = found.IsDBNull(0) ? null : found.GetString(0);
    }
    if (systemKey == "Administrator")
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["role"] = ["The Administrator role cannot be edited."] });
    var name = request.Name?.Trim();
    if (systemKey is null && (string.IsNullOrEmpty(name) || name.Length > 60 || Enum.TryParse<UserRole>(name, true, out _) || name.Equals("Staff", StringComparison.OrdinalIgnoreCase)))
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["role"] = ["Enter a role name of 1–60 characters (not a built-in role name) and valid permissions."] });
    await using var command = new NpgsqlCommand(
        systemKey is null
            ? "UPDATE roles SET name = @name, permissions = @permissions WHERE id = @id"
            : "UPDATE roles SET permissions = @permissions WHERE id = @id",
        connection, transaction);
    command.Parameters.AddWithValue("id", id);
    if (systemKey is null) command.Parameters.AddWithValue("name", name!);
    command.Parameters.AddWithValue("permissions", NpgsqlDbType.Array | NpgsqlDbType.Text, permissions);
    try
    {
        await command.ExecuteNonQueryAsync();
        await Audit.WriteAsync(connection, transaction, actorId, "role.updated", "role", id);
        await transaction.CommitAsync();
    }
    catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.UniqueViolation)
    {
        return Results.Conflict(new { error = "A role with that name already exists." });
    }
    PermissionCache.Clear();
    return Results.NoContent();
}).RequireAuthorization("AdministratorOnly");

api.MapPost("/roles/{id:guid}/preview", async (Guid id, ClaimsPrincipal principal, NpgsqlDataSource db, IConfiguration config) =>
{
    var userId = Guid.Parse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub)!);
    var username = principal.FindFirstValue(JwtRegisteredClaimNames.UniqueName)!;
    var restaurantId = Guid.Parse(principal.FindFirstValue("restaurant_id")!);
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    var access = await UserAccess.LoadAsync(connection, userId, id);
    if (access is null) return Results.NotFound();
    await using var nameCommand = new NpgsqlCommand("SELECT name FROM restaurants", connection);
    var restaurantName = (string)(await nameCommand.ExecuteScalarAsync())!;
    var token = AuthToken.CreatePreview(userId, username, access.Role, restaurantId, id, config["Jwt:Key"]!);
    return Results.Ok(new LoginResponse(token, username, access.Role, restaurantName, restaurantId, access.RoleName, access.Permissions, true));
}).RequireAuthorization("AdministratorOnly");

api.MapDelete("/roles/{id:guid}", async (Guid id, ClaimsPrincipal principal, NpgsqlDataSource db) =>
{
    var actorId = Guid.Parse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub)!);
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var transaction = await connection.BeginTransactionAsync();
    await using var lookup = new NpgsqlCommand("""
        SELECT r.system_key, (SELECT count(*) FROM app_users u WHERE u.role_id = r.id)
        FROM roles r WHERE r.id = @id FOR UPDATE
        """, connection, transaction);
    lookup.Parameters.AddWithValue("id", id);
    string? systemKey;
    long members;
    await using (var found = await lookup.ExecuteReaderAsync())
    {
        if (!await found.ReadAsync()) return Results.NotFound();
        systemKey = found.IsDBNull(0) ? null : found.GetString(0);
        members = found.GetInt64(1);
    }
    if (systemKey is not null)
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["role"] = ["Built-in roles cannot be deleted."] });
    if (members > 0)
        return Results.Conflict(new { error = "This role still has members. Reassign them before deleting it." });
    await using var delete = new NpgsqlCommand("DELETE FROM roles WHERE id = @id", connection, transaction);
    delete.Parameters.AddWithValue("id", id);
    await delete.ExecuteNonQueryAsync();
    await Audit.WriteAsync(connection, transaction, actorId, "role.deleted", "role", id);
    await transaction.CommitAsync();
    PermissionCache.Clear();
    return Results.NoContent();
}).RequireAuthorization("AdministratorOnly");

api.MapGet("/activity", async (int? limit, ClaimsPrincipal principal, NpgsqlDataSource db) =>
{
    var pageSize = Math.Clamp(limit ?? 50, 1, 100);
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var command = new NpgsqlCommand("""
        SELECT a.id, u.username, a.action, a.entity, a.entity_id, a.created_at
        FROM activity_logs a JOIN app_users u ON u.id = a.actor_id
        ORDER BY a.created_at DESC LIMIT @limit
        """, connection);
    command.Parameters.AddWithValue("limit", pageSize);
    await using var reader = await command.ExecuteReaderAsync();
    var entries = new List<object>();
    while (await reader.ReadAsync())
        entries.Add(new { Id = reader.GetGuid(0), Username = reader.GetString(1), Action = reader.GetString(2), Entity = reader.GetString(3), EntityId = reader.GetGuid(4), CreatedAt = reader.GetFieldValue<DateTimeOffset>(5) });
    return Results.Ok(entries);
}).RequireAuthorization("AdministratorOnly");

api.MapGet("/customers", async (ClaimsPrincipal principal, NpgsqlDataSource db) =>
{
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var command = new NpgsqlCommand("""
        SELECT c.id, c.name, c.phone, c.created_at, COUNT(o.id), MAX(o.created_at)
        FROM customers c
        LEFT JOIN orders o ON o.customer_id = c.id
        GROUP BY c.id
        ORDER BY MAX(o.created_at) DESC NULLS LAST, c.name
        """, connection);
    await using var reader = await command.ExecuteReaderAsync();
    var customers = new List<CustomerResponse>();
    while (await reader.ReadAsync())
        customers.Add(new CustomerResponse(
            reader.GetGuid(0), reader.GetString(1), reader.GetString(2),
            reader.GetFieldValue<DateTimeOffset>(3), reader.GetInt64(4),
            reader.IsDBNull(5) ? null : reader.GetFieldValue<DateTimeOffset>(5)));
    return Results.Ok(customers);
}).RequireAuthorization("CustomersView");

api.MapGet("/customers/{id:guid}/orders", async (Guid id, ClaimsPrincipal principal, NpgsqlDataSource db) =>
{
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var command = new NpgsqlCommand("""
        SELECT o.id, o.order_number, o.order_type, o.table_id, o.status, o.subtotal,
               o.discount_amount, o.total, o.created_at, o.customer_name, o.customer_phone,
               o.fulfillment_details, o.paid_at IS NOT NULL,
               i.menu_item_id, i.item_name, i.quantity, i.unit_price, i.notes,
               o.delivery_latitude, o.delivery_longitude, r.latitude, r.longitude
        FROM orders o
        CROSS JOIN restaurants r
        LEFT JOIN order_items i ON i.order_id = o.id
        WHERE o.customer_id = @customer
          AND r.id = o.restaurant_id
        ORDER BY o.created_at DESC, i.item_name
        """, connection);
    command.Parameters.AddWithValue("customer", id);
    await using var reader = await command.ExecuteReaderAsync();
    var orders = new Dictionary<Guid, MutableOrderResponse>();
    while (await reader.ReadAsync())
    {
        var orderId = reader.GetGuid(0);
        if (!orders.TryGetValue(orderId, out var order))
        {
            order = new MutableOrderResponse(
                orderId, reader.GetInt64(1), Enum.Parse<OrderType>(reader.GetString(2)),
                reader.IsDBNull(3) ? null : reader.GetGuid(3),
                Enum.Parse<OrderStatus>(reader.GetString(4)), reader.GetDecimal(5),
                reader.GetDecimal(6), reader.GetDecimal(7), reader.GetFieldValue<DateTimeOffset>(8), [],
                reader.IsDBNull(9) ? null : reader.GetString(9),
                reader.IsDBNull(10) ? null : reader.GetString(10),
                reader.GetString(11), reader.GetBoolean(12),
                reader.IsDBNull(18) ? null : reader.GetDouble(18),
                reader.IsDBNull(19) ? null : reader.GetDouble(19),
                reader.IsDBNull(20) ? null : reader.GetDouble(20),
                reader.IsDBNull(21) ? null : reader.GetDouble(21));
            orders[orderId] = order;
        }
        if (!reader.IsDBNull(13))
            order.Items.Add(new OrderLineResponse(
                reader.GetGuid(13), reader.GetString(14), reader.GetInt32(15),
                reader.GetDecimal(16), reader.GetString(17)));
    }
    return Results.Ok(orders.Values.Select(order => order.ToResponse()));
}).RequireAuthorization("CustomersView");

api.MapGet("/menu", async (ClaimsPrincipal principal, NpgsqlDataSource db) =>
{
    const string sql = """
        SELECT c.id, c.name, c.sort_order,
               i.id, i.name, i.description, i.price, i.image_url, i.is_available
        FROM menu_categories c
        LEFT JOIN menu_items i ON i.category_id = c.id
        ORDER BY c.sort_order, c.name, i.name
        """;
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var command = new NpgsqlCommand(sql, connection);
    await using var reader = await command.ExecuteReaderAsync();
    var categories = new Dictionary<Guid, CategoryResponse>();
    while (await reader.ReadAsync())
    {
        var id = reader.GetGuid(0);
        if (!categories.TryGetValue(id, out var category))
        {
            category = new CategoryResponse(id, reader.GetString(1), reader.GetInt32(2), []);
            categories.Add(id, category);
        }
        if (!reader.IsDBNull(3))
        {
            category.Items.Add(new MenuItemResponse(
                reader.GetGuid(3), reader.GetString(4), reader.GetString(5),
                reader.GetDecimal(6), reader.IsDBNull(7) ? null : reader.GetString(7), reader.GetBoolean(8)));
        }
    }
    return Results.Ok(categories.Values);
}).RequireAuthorization("Orders");

api.MapPost("/menu/categories", async (CategoryRequest request, ClaimsPrincipal principal, NpgsqlDataSource db, IHubContext<RestaurantUpdatesHub> updates) =>
{
    if (string.IsNullOrWhiteSpace(request.Name))
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["name"] = ["Category name is required."] });

    var id = Guid.NewGuid();
    var actorId = Guid.Parse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub)!);
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var transaction = await connection.BeginTransactionAsync();
    await using var command = new NpgsqlCommand(
        "INSERT INTO menu_categories (id, name, sort_order) VALUES (@id, @name, @sort) RETURNING id, name, sort_order",
        connection, transaction);
    command.Parameters.AddWithValue("id", id);
    command.Parameters.AddWithValue("name", request.Name.Trim());
    command.Parameters.AddWithValue("sort", request.SortOrder);
    try
    {
        await using var reader = await command.ExecuteReaderAsync();
        await reader.ReadAsync();
        var category = new { Id = reader.GetGuid(0), Name = reader.GetString(1), SortOrder = reader.GetInt32(2) };
        await reader.CloseAsync();
        await Audit.WriteAsync(connection, transaction, actorId, "menu.category_created", "category", id);
        await transaction.CommitAsync();
        await updates.Clients.Group(TenantGroups.Workspace(principal)).SendAsync("MenuChanged");
        return Results.Created($"/api/menu/categories/{id}", category);
    }
    catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.UniqueViolation)
    {
        return Results.Conflict(new { error = "A category with that name already exists." });
    }
}).RequireAuthorization("MenuEdit");

api.MapPost("/menu/items", async (MenuItemRequest request, ClaimsPrincipal principal, NpgsqlDataSource db, IHubContext<RestaurantUpdatesHub> updates) =>
{
    if (string.IsNullOrWhiteSpace(request.Name) || request.Price is < 0 or > 1_000_000m)
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["item"] = ["A name and a price between 0 and 1,000,000 are required."] });

    var id = Guid.NewGuid();
    var actorId = Guid.Parse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub)!);
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var transaction = await connection.BeginTransactionAsync();
    await using var command = new NpgsqlCommand("""
        INSERT INTO menu_items (id, category_id, name, description, price, image_url, is_available)
        SELECT @id, c.id, @name, @description, @price, @image, @available
        FROM menu_categories c WHERE c.id = @category
        """, connection, transaction);
    command.Parameters.AddWithValue("id", id);
    command.Parameters.AddWithValue("category", request.CategoryId);
    command.Parameters.AddWithValue("name", request.Name.Trim());
    command.Parameters.AddWithValue("description", request.Description?.Trim() ?? "");
    command.Parameters.AddWithValue("price", request.Price);
    command.Parameters.AddWithValue("image", NpgsqlDbType.Text, (object?)request.ImageUrl ?? DBNull.Value);
    command.Parameters.AddWithValue("available", request.IsAvailable);
    try
    {
        // La llave foránea ignora RLS: el SELECT sobre menu_categories garantiza que la categoría sea de este restaurante.
        if (await command.ExecuteNonQueryAsync() == 0)
            return Results.ValidationProblem(new Dictionary<string, string[]> { ["categoryId"] = ["The selected category does not exist."] });
        await Audit.WriteAsync(connection, transaction, actorId, "menu.item_created", "menu_item", id);
        await transaction.CommitAsync();
        await updates.Clients.Group(TenantGroups.Workspace(principal)).SendAsync("MenuChanged");
    }
    catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.ForeignKeyViolation)
    {
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["categoryId"] = ["The selected category does not exist."] });
    }
    return Results.Created($"/api/menu/items/{id}", new { id });
}).RequireAuthorization("MenuEdit");

api.MapPut("/menu/items/{id:guid}", async (Guid id, MenuItemRequest request, ClaimsPrincipal principal, NpgsqlDataSource db, IHubContext<RestaurantUpdatesHub> updates) =>
{
    if (string.IsNullOrWhiteSpace(request.Name) || request.Price is < 0 or > 1_000_000m)
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["item"] = ["A name and a price between 0 and 1,000,000 are required."] });
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var transaction = await connection.BeginTransactionAsync();
    await using var command = new NpgsqlCommand("""
        UPDATE menu_items SET category_id = @category, name = @name, description = @description,
            price = @price, image_url = @image, is_available = @available
        WHERE id = @id AND EXISTS (SELECT 1 FROM menu_categories c WHERE c.id = @category)
        """, connection, transaction);
    command.Parameters.AddWithValue("id", id);
    command.Parameters.AddWithValue("category", request.CategoryId);
    command.Parameters.AddWithValue("name", request.Name.Trim());
    command.Parameters.AddWithValue("description", request.Description?.Trim() ?? "");
    command.Parameters.AddWithValue("price", request.Price);
    command.Parameters.AddWithValue("image", NpgsqlDbType.Text, (object?)request.ImageUrl ?? DBNull.Value);
    command.Parameters.AddWithValue("available", request.IsAvailable);
    try
    {
        if (await command.ExecuteNonQueryAsync() == 0) return Results.NotFound();
        var actorId = Guid.Parse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub)!);
        await Audit.WriteAsync(connection, transaction, actorId, "menu.item_updated", "menu_item", id);
        await transaction.CommitAsync();
        await updates.Clients.Group(TenantGroups.Workspace(principal)).SendAsync("MenuChanged");
    }
    catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.ForeignKeyViolation)
    {
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["categoryId"] = ["The selected category does not exist."] });
    }
    return Results.NoContent();
}).RequireAuthorization("MenuEdit");

api.MapPost("/tables/{id:guid}/reservation-lock", async (
    Guid id,
    ReservationTableLockRequest request,
    ClaimsPrincipal principal,
    NpgsqlDataSource db,
    IHubContext<RestaurantUpdatesHub> updates,
    IHubContext<PublicReservationHub> publicUpdates) =>
{
    if (request.RequestedAt < DateTimeOffset.UtcNow.AddMinutes(-5) ||
        request.RequestedAt > DateTimeOffset.UtcNow.AddDays(180))
    {
        return Results.ValidationProblem(new Dictionary<string, string[]> {
            ["requestedAt"] = ["Elige una fecha desde ahora hasta 6 meses."]
        });
    }
    var ownerKey = principal.FindFirstValue(JwtRegisteredClaimNames.Sub);
    if (string.IsNullOrWhiteSpace(ownerKey))
        return Results.Unauthorized();
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    var error = await ReservationTableLocks.AcquireAsync(connection, id, request.RequestedAt.ToUniversalTime(), ownerKey);
    if (error is not null)
        return Results.Conflict(new ReservationTableLockResponse(id, 0, error));
    await updates.Clients.Group(TenantGroups.Workspace(principal)).SendAsync("TableLockChanged", new { id });
    await publicUpdates.Clients.Group(TenantGroups.PublicReservations(principal)).SendAsync("TableLockChanged", new { id });
    return Results.Ok(new ReservationTableLockResponse(id, 300));
}).RequireAuthorization("Reservations");

api.MapPost("/tables/{id:guid}/reservation-lock/renew", async (
    Guid id,
    ClaimsPrincipal principal,
    NpgsqlDataSource db) =>
{
    var ownerKey = principal.FindFirstValue(JwtRegisteredClaimNames.Sub);
    if (string.IsNullOrWhiteSpace(ownerKey))
        return Results.Unauthorized();
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    var renewed = await ReservationTableLocks.RenewAsync(connection, id, ownerKey);
    return renewed
        ? Results.Ok(new ReservationTableLockResponse(id, 300))
        : Results.Conflict(new ReservationTableLockResponse(id, 0, "La mesa dejó de estar bloqueada para ti."));
}).RequireAuthorization("Reservations");

api.MapDelete("/tables/{id:guid}/reservation-lock", async (
    Guid id,
    ClaimsPrincipal principal,
    NpgsqlDataSource db,
    IHubContext<RestaurantUpdatesHub> updates,
    IHubContext<PublicReservationHub> publicUpdates) =>
{
    var ownerKey = principal.FindFirstValue(JwtRegisteredClaimNames.Sub);
    if (string.IsNullOrWhiteSpace(ownerKey))
        return Results.Unauthorized();
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await ReservationTableLocks.ReleaseAsync(connection, id, ownerKey);
    await updates.Clients.Group(TenantGroups.Workspace(principal)).SendAsync("TableLockChanged", new { id });
    await publicUpdates.Clients.Group(TenantGroups.PublicReservations(principal)).SendAsync("TableLockChanged", new { id });
    return Results.NoContent();
}).RequireAuthorization("Reservations");

api.MapGet("/tables", async (ClaimsPrincipal principal, NpgsqlDataSource db) =>
{
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    var ownerKey = principal.FindFirstValue(JwtRegisteredClaimNames.Sub) ?? "";
    await using var command = new NpgsqlCommand("""
        SELECT t.id, t.name, t.seats, t.is_active, t.layout_x, t.layout_y, t.layout_shape, t.layout_room_id,
               t.layout_visible,
               (t.manually_occupied OR EXISTS(
                   SELECT 1 FROM orders o
                   WHERE o.table_id = t.id AND o.status <> 'Completed' AND o.status <> 'Cancelled'
               ) OR EXISTS(
                   SELECT 1 FROM customer_reservations r
                   WHERE r.table_id = t.id AND r.status = 'Confirmed'
                     AND now() BETWEEN r.requested_at AND r.requested_at + interval '1 hour'
               )),
               t.manually_occupied,
               EXISTS(
                   SELECT 1 FROM orders o
                   WHERE o.table_id = t.id AND o.status <> 'Completed' AND o.status <> 'Cancelled'
               ),
               EXISTS(
                   SELECT 1 FROM customer_reservations r
                   WHERE r.table_id = t.id AND r.status = 'Confirmed'
                     AND now() >= r.requested_at - interval '1 hour' AND now() < r.requested_at
               ),
               EXISTS(
                   SELECT 1 FROM reservation_table_locks l
                   WHERE l.table_id = t.id AND l.expires_at > now() AND l.owner_key <> @owner
                     AND l.requested_at + interval '1 hour' >= now()
                     AND l.requested_at - interval '1 hour' <= now() + interval '2 hours'
               )
        FROM dining_tables t ORDER BY t.name
        """, connection);
    command.Parameters.AddWithValue("owner", ownerKey);
    await using var reader = await command.ExecuteReaderAsync();
    var tables = new List<TableResponse>();
    while (await reader.ReadAsync())
        tables.Add(new TableResponse(
            reader.GetGuid(0),
            reader.GetString(1),
            reader.GetInt32(2),
            reader.GetBoolean(3),
            reader.GetBoolean(9),
            reader.IsDBNull(4) ? null : reader.GetInt32(4),
            reader.IsDBNull(5) ? null : reader.GetInt32(5),
            reader.GetString(6),
            reader.IsDBNull(7) ? null : reader.GetGuid(7),
            reader.GetBoolean(8),
            reader.GetBoolean(10),
            reader.GetBoolean(11),
            reader.GetBoolean(12),
            reader.GetBoolean(13)));
    return Results.Ok(tables);
}).RequireAuthorization("Orders");

api.MapPut("/tables/{id:guid}/occupancy", async (
    Guid id,
    TableOccupancyRequest request,
    ClaimsPrincipal principal,
    NpgsqlDataSource db,
    IHubContext<RestaurantUpdatesHub> updates) =>
{
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var command = new NpgsqlCommand("""
        UPDATE dining_tables t
        SET manually_occupied = @occupied
        WHERE t.id = @id
          AND (@occupied = true OR NOT EXISTS(
              SELECT 1 FROM orders o
              WHERE o.table_id = t.id
                AND o.status NOT IN ('Completed', 'Cancelled')
          ))
        """, connection);
    command.Parameters.AddWithValue("id", id);
    command.Parameters.AddWithValue("occupied", request.IsOccupied);
    if (await command.ExecuteNonQueryAsync() == 0)
    {
        await using var existsCommand = new NpgsqlCommand(
            "SELECT EXISTS(SELECT 1 FROM dining_tables WHERE id = @id)", connection);
        existsCommand.Parameters.AddWithValue("id", id);
        if (!(bool)(await existsCommand.ExecuteScalarAsync())!)
            return Results.NotFound();
        return Results.Conflict(new { error = "No se puede liberar la mesa mientras tenga un pedido activo." });
    }

    await updates.Clients.Group(TenantGroups.Workspace(principal)).SendAsync("TablesChanged");
    return Results.NoContent();
}).RequireAuthorization("TablesOccupy");

api.MapPut("/tables/layout", async (TableLayoutRequest request, ClaimsPrincipal principal, NpgsqlDataSource db, IHubContext<RestaurantUpdatesHub> updates) =>
{
    if (request.Tables is null || request.Tables.Count > 200 ||
        request.Tables.Any(table => table.X is < 0 or > 980 || table.Y is < 0 or > 10000 ||
            table.Shape is not ("round" or "square")) ||
        request.Tables.Select(table => table.Id).Distinct().Count() != request.Tables.Count)
    {
        return Results.ValidationProblem(new Dictionary<string, string[]>
        {
            ["tables"] = ["El plano debe incluir hasta 200 mesas, con posiciones dentro del área y una forma válida."]
        });
    }

    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var transaction = await connection.BeginTransactionAsync();
    var roomIds = request.Tables.Where(table => table.RoomId is not null)
        .Select(table => table.RoomId!.Value.ToString()).Distinct().ToArray();
    if (roomIds.Length > 0)
    {
        await using var roomCommand = new NpgsqlCommand("""
            SELECT COUNT(DISTINCT item->>'id')
            FROM restaurants, jsonb_array_elements(floor_plan->'objects') AS items(item)
            WHERE item->>'kind' = 'room' AND item->>'id' = ANY(@rooms)
            """, connection, transaction);
        roomCommand.Parameters.Add("rooms", NpgsqlDbType.Array | NpgsqlDbType.Text).Value = roomIds;
        if ((long)(await roomCommand.ExecuteScalarAsync())! != roomIds.Length)
            return Results.ValidationProblem(new Dictionary<string, string[]> { ["tables"] = ["Una mesa está asignada a un salón que no existe."] });
    }

    await using (var updateCommand = new NpgsqlCommand("""
        UPDATE dining_tables
        SET layout_x = @x, layout_y = @y, layout_shape = @shape, layout_room_id = @room
        WHERE id = @id
        """, connection, transaction))
    {
        var id = updateCommand.Parameters.Add("id", NpgsqlDbType.Uuid);
        var x = updateCommand.Parameters.Add("x", NpgsqlDbType.Integer);
        var y = updateCommand.Parameters.Add("y", NpgsqlDbType.Integer);
        var shape = updateCommand.Parameters.Add("shape", NpgsqlDbType.Text);
        var room = updateCommand.Parameters.Add("room", NpgsqlDbType.Uuid);
        foreach (var table in request.Tables)
        {
            id.Value = table.Id;
            x.Value = table.X;
            y.Value = table.Y;
            shape.Value = table.Shape;
            room.Value = table.RoomId is { } roomId ? roomId : DBNull.Value;
            if (await updateCommand.ExecuteNonQueryAsync() != 1)
            {
                await transaction.RollbackAsync();
                return Results.ValidationProblem(new Dictionary<string, string[]>
                {
                    ["tables"] = ["Una mesa del plano no existe o no pertenece a este restaurante."]
                });
            }
        }
    }
    await transaction.CommitAsync();
    await updates.Clients.Group(TenantGroups.Workspace(principal)).SendAsync("TablesChanged");
    return Results.NoContent();
}).RequireAuthorization("FloorPlanEdit");

api.MapGet("/floor-plan", async (ClaimsPrincipal principal, NpgsqlDataSource db) =>
{
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var command = new NpgsqlCommand("SELECT floor_plan FROM restaurants", connection);
    await using var reader = await command.ExecuteReaderAsync();
    if (!await reader.ReadAsync())
        return Results.NotFound();
    var plan = JsonSerializer.Deserialize<FloorPlanDocument>(reader.GetString(0), JsonSerializerOptions.Web);
    return Results.Ok(plan ?? new FloorPlanDocument([]));
}).RequireAuthorization("FloorPlanEdit");

api.MapPut("/floor-plan", async (FloorPlanDocument request, ClaimsPrincipal principal, NpgsqlDataSource db) =>
{
    if (request.Objects is null || request.Objects.Count > 500 ||
        request.Objects.Select(item => item.Id).Distinct().Count() != request.Objects.Count ||
        request.Objects.Any(item =>
            item.Kind is not ("room" or "wall" or "rectangle" or "circle" or "triangle") ||
            item.X is < 0 or > 1080 || item.Y is < 0 or > 10000 ||
            item.Width is < 12 or > 1100 || item.Height is < 12 or > 10000 ||
            item.X + item.Width > 1100 || item.Y + item.Height > 10000 ||
            item.Label is { Length: > 60 } ||
            item.Seats is < 1 or > 100))
    {
        return Results.ValidationProblem(new Dictionary<string, string[]>
        {
            ["objects"] = ["El plano contiene formas duplicadas o dimensiones fuera del área permitida."]
        });
    }

    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var command = new NpgsqlCommand(
        "UPDATE restaurants SET floor_plan = @plan WHERE id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid",
        connection);
    command.Parameters.AddWithValue("plan", NpgsqlDbType.Jsonb, JsonSerializer.Serialize(request, JsonSerializerOptions.Web));
    if (await command.ExecuteNonQueryAsync() != 1)
        return Results.NotFound();
    return Results.NoContent();
}).RequireAuthorization("FloorPlanEdit");

api.MapPost("/floor-plan/tables", async (MarkFloorShapeAsTableRequest request, ClaimsPrincipal principal, NpgsqlDataSource db, IHubContext<RestaurantUpdatesHub> updates) =>
{
    var name = request.Name?.Trim();
    var isActive = !string.IsNullOrWhiteSpace(name);
    var activeName = isActive ? name : null;
    if (request.ObjectId == Guid.Empty || name?.Length > 80 || request.Seats is < 1 or > 100)
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["table"] = ["La capacidad debe estar entre 1 y 100 personas y el nombre no puede superar 80 caracteres."] });

    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var transaction = await connection.BeginTransactionAsync();
    await using var planCommand = new NpgsqlCommand(
        "SELECT floor_plan FROM restaurants WHERE id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid FOR UPDATE",
        connection, transaction);
    await using var planReader = await planCommand.ExecuteReaderAsync();
    if (!await planReader.ReadAsync())
        return Results.NotFound();
    var planJson = planReader.GetString(0);
    await planReader.CloseAsync();

    var plan = JsonSerializer.Deserialize<FloorPlanDocument>(planJson, JsonSerializerOptions.Web) ?? new FloorPlanDocument([]);
    var objects = plan.Objects ?? [];
    var shape = objects.FirstOrDefault(item => item.Id == request.ObjectId);
    if (shape is null || shape.Kind is "room" or "wall")
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["objectId"] = ["Selecciona un círculo, triángulo o rectángulo para convertirlo en mesa."] });
    if (shape.TableId is not null)
        return Results.Conflict(new { error = "Esta forma ya está vinculada a una mesa." });

    var roomId = request.RoomId ?? shape.RoomId;
    if (roomId is { } selectedRoomId && !objects.Any(item => item.Id == selectedRoomId && item.Kind == "room"))
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["roomId"] = ["El salón de esta forma ya no existe."] });

    var tableId = Guid.NewGuid();
    var tableName = activeName ?? $"Mesa inactiva {tableId.ToString("N")[..8]}";
    var actorId = Guid.Parse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub)!);
    var tableShape = shape.Kind == "circle" ? "round" : "square";
    var tableX = Math.Min(shape.X, 980);
    var tableY = shape.Y;
    var updatedPlan = new FloorPlanDocument(objects
        .Select(item => item.Id == shape.Id
            ? item with
            {
                TableId = tableId,
                Label = activeName is null ? null : activeName[..Math.Min(activeName.Length, 60)],
                Seats = request.Seats,
                RoomId = roomId
            }
            : item)
        .ToList());

    await using var insertCommand = new NpgsqlCommand("""
        INSERT INTO dining_tables (id, name, seats, is_active, layout_x, layout_y, layout_shape, layout_room_id)
        VALUES (@id, @name, @seats, @active, @x, @y, @shape, @room)
        """, connection, transaction);
    insertCommand.Parameters.AddWithValue("id", tableId);
    insertCommand.Parameters.AddWithValue("name", tableName);
    insertCommand.Parameters.AddWithValue("seats", request.Seats);
    insertCommand.Parameters.AddWithValue("active", isActive);
    insertCommand.Parameters.AddWithValue("x", tableX);
    insertCommand.Parameters.AddWithValue("y", tableY);
    insertCommand.Parameters.AddWithValue("shape", tableShape);
    insertCommand.Parameters.AddWithValue("room", roomId is { } selectedRoom ? selectedRoom : DBNull.Value);
    try
    {
        await insertCommand.ExecuteNonQueryAsync();
    }
    catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.UniqueViolation)
    {
        return Results.Conflict(new { error = "Ya existe una mesa con ese nombre." });
    }

    await using var updatePlanCommand = new NpgsqlCommand(
        "UPDATE restaurants SET floor_plan = @plan WHERE id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid",
        connection, transaction);
    updatePlanCommand.Parameters.AddWithValue("plan", NpgsqlDbType.Jsonb, JsonSerializer.Serialize(updatedPlan, JsonSerializerOptions.Web));
    if (await updatePlanCommand.ExecuteNonQueryAsync() != 1)
        return Results.NotFound();

    await Audit.WriteAsync(connection, transaction, actorId, "table.created", "table", tableId);
    await transaction.CommitAsync();
    await updates.Clients.Group(TenantGroups.Workspace(principal)).SendAsync("TablesChanged");
    return Results.Created($"/api/tables/{tableId}",
        new TableResponse(tableId, tableName, request.Seats, isActive, false, tableX, tableY, tableShape, roomId));
}).RequireAuthorization("FloorPlanEdit");

api.MapDelete("/tables/{id:guid}/floor-plan", async (Guid id, ClaimsPrincipal principal, NpgsqlDataSource db, IHubContext<RestaurantUpdatesHub> updates) =>
{
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var transaction = await connection.BeginTransactionAsync();
    await using var hideCommand = new NpgsqlCommand("""
        UPDATE dining_tables
        SET layout_visible = false
        WHERE id = @id AND layout_visible = true
        """, connection, transaction);
    hideCommand.Parameters.AddWithValue("id", id);
    if (await hideCommand.ExecuteNonQueryAsync() != 1)
        return Results.NotFound();

    var actorId = Guid.Parse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub)!);
    await Audit.WriteAsync(connection, transaction, actorId, "table.removed_from_floor_plan", "table", id);
    await transaction.CommitAsync();
    await updates.Clients.Group(TenantGroups.Workspace(principal)).SendAsync("TablesChanged");
    return Results.NoContent();
}).RequireAuthorization("FloorPlanEdit");

api.MapPut("/tables/{id:guid}/floor-plan", async (
    Guid id,
    RestoreTableRequest request,
    ClaimsPrincipal principal,
    NpgsqlDataSource db,
    IHubContext<RestaurantUpdatesHub> updates) =>
{
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var transaction = await connection.BeginTransactionAsync();
    await using var tableCommand = new NpgsqlCommand("""
        SELECT layout_x, layout_y, layout_room_id, layout_visible
        FROM dining_tables WHERE id = @id FOR UPDATE
        """, connection, transaction);
    tableCommand.Parameters.AddWithValue("id", id);
    await using var tableReader = await tableCommand.ExecuteReaderAsync();
    if (!await tableReader.ReadAsync())
        return Results.NotFound();
    var originalX = tableReader.IsDBNull(0) ? (int?)null : tableReader.GetInt32(0);
    var originalY = tableReader.IsDBNull(1) ? (int?)null : tableReader.GetInt32(1);
    var originalRoomId = tableReader.IsDBNull(2) ? (Guid?)null : tableReader.GetGuid(2);
    var isVisible = tableReader.GetBoolean(3);
    await tableReader.CloseAsync();
    if (isVisible)
        return Results.Conflict(new { error = "Esta mesa ya está visible en el plano." });

    await using var planCommand = new NpgsqlCommand(
        "SELECT floor_plan FROM restaurants WHERE id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid FOR UPDATE",
        connection, transaction);
    var planJson = await planCommand.ExecuteScalarAsync() as string;
    if (planJson is null)
        return Results.NotFound();

    var plan = JsonSerializer.Deserialize<FloorPlanDocument>(planJson, JsonSerializerOptions.Web)
        ?? new FloorPlanDocument([]);
    var rooms = (plan.Objects ?? []).Where(item => item.Kind == "room").ToList();
    var roomId = request.RoomId ?? originalRoomId ?? rooms.FirstOrDefault()?.Id;
    if (request.RoomId is { } requestedRoom && rooms.All(room => room.Id != requestedRoom))
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["roomId"] = ["El salón seleccionado no existe."] });

    var occupied = new List<(int X, int Y)>();
    await using (var occupiedCommand = new NpgsqlCommand("""
        SELECT layout_x, layout_y FROM dining_tables
        WHERE layout_visible = true AND id <> @id
        ORDER BY name
        """, connection, transaction))
    {
        occupiedCommand.Parameters.AddWithValue("id", id);
        await using var reader = await occupiedCommand.ExecuteReaderAsync();
        var index = 0;
        while (await reader.ReadAsync())
        {
            occupied.Add((
                reader.IsDBNull(0) ? 42 + index % 5 * 205 : reader.GetInt32(0),
                reader.IsDBNull(1) ? 42 + index / 5 * 160 : reader.GetInt32(1)));
            index++;
        }
    }

    (int X, int Y)? position = originalX is { } x && originalY is { } y ? (x, y) : null;
    if (position is { } existingPosition && occupied.Any(table =>
        Math.Abs(existingPosition.X - table.X) < 140 && Math.Abs(existingPosition.Y - table.Y) < 130))
        position = null;
    position ??= FloorPlanPlacementRules.FindAvailablePosition(occupied);
    if (position is null)
        return Results.Conflict(new { error = "No hay espacio disponible para restaurar esta mesa en el plano." });

    var updatedPlan = new FloorPlanDocument((plan.Objects ?? [])
        .Select(item => item.TableId == id ? item with { RoomId = roomId } : item)
        .ToList());
    await using (var updatePlanCommand = new NpgsqlCommand(
        "UPDATE restaurants SET floor_plan = @plan WHERE id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid",
        connection, transaction))
    {
        updatePlanCommand.Parameters.AddWithValue(
            "plan", NpgsqlDbType.Jsonb,
            JsonSerializer.Serialize(updatedPlan, JsonSerializerOptions.Web));
        if (await updatePlanCommand.ExecuteNonQueryAsync() != 1)
            return Results.NotFound();
    }

    await using var restoreCommand = new NpgsqlCommand("""
        UPDATE dining_tables
        SET layout_visible = true, layout_x = @x, layout_y = @y, layout_room_id = @room
        WHERE id = @id AND layout_visible = false
        """, connection, transaction);
    restoreCommand.Parameters.AddWithValue("id", id);
    restoreCommand.Parameters.AddWithValue("x", position.Value.X);
    restoreCommand.Parameters.AddWithValue("y", position.Value.Y);
    restoreCommand.Parameters.AddWithValue("room", NpgsqlDbType.Uuid, (object?)roomId ?? DBNull.Value);
    if (await restoreCommand.ExecuteNonQueryAsync() != 1)
        return Results.NotFound();

    var actorId = Guid.Parse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub)!);
    await Audit.WriteAsync(connection, transaction, actorId, "table.restored_to_floor_plan", "table", id);
    await transaction.CommitAsync();
    await updates.Clients.Group(TenantGroups.Workspace(principal)).SendAsync("TablesChanged");
    return Results.NoContent();
}).RequireAuthorization("FloorPlanEdit");

api.MapPut("/tables/{id:guid}", async (Guid id, TableRequest request, ClaimsPrincipal principal, NpgsqlDataSource db, IHubContext<RestaurantUpdatesHub> updates) =>
{
    if (string.IsNullOrWhiteSpace(request.Name) || request.Seats is < 1 or > 100 ||
        request.Shape is not ("round" or "square"))
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["table"] = ["Escribe el nombre, entre 1 y 100 puestos y una forma válida."] });

    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    if (request.RoomId is { } roomId)
    {
        await using var roomCommand = new NpgsqlCommand("""
            SELECT EXISTS (
                SELECT 1 FROM restaurants,
                    jsonb_array_elements(floor_plan->'objects') AS items(item)
                WHERE item->>'id' = @room AND item->>'kind' = 'room'
            )
            """, connection);
        roomCommand.Parameters.AddWithValue("room", roomId.ToString());
        if (await roomCommand.ExecuteScalarAsync() is not true)
            return Results.ValidationProblem(new Dictionary<string, string[]> { ["roomId"] = ["El salón seleccionado no existe."] });
    }

    await using var command = new NpgsqlCommand("""
        UPDATE dining_tables SET name = @name, seats = @seats, is_active = @active, layout_shape = @shape, layout_room_id = @room
        WHERE id = @id
        """, connection);
    command.Parameters.AddWithValue("id", id);
    command.Parameters.AddWithValue("name", request.Name.Trim());
    command.Parameters.AddWithValue("seats", request.Seats);
    command.Parameters.AddWithValue("active", !string.IsNullOrWhiteSpace(request.Name));
    command.Parameters.AddWithValue("shape", request.Shape);
    command.Parameters.AddWithValue("room", request.RoomId is { } selectedRoom ? selectedRoom : DBNull.Value);
    try
    {
        if (await command.ExecuteNonQueryAsync() != 1)
            return Results.NotFound();
    }
    catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.UniqueViolation)
    {
        return Results.Conflict(new { error = "Ya existe una mesa con ese nombre." });
    }
    await updates.Clients.Group(TenantGroups.Workspace(principal)).SendAsync("TablesChanged");
    return Results.NoContent();
}).RequireAuthorization("FloorPlanEdit");

api.MapPost("/tables", async (TableRequest request, ClaimsPrincipal principal, NpgsqlDataSource db, IHubContext<RestaurantUpdatesHub> updates) =>
{
    if (string.IsNullOrWhiteSpace(request.Name) || request.Seats is < 1 or > 100 ||
        request.Shape is not ("round" or "square"))
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["table"] = ["Escribe el nombre de la mesa, un número positivo de puestos y una forma válida."] });
    var id = Guid.NewGuid();
    var actorId = Guid.Parse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub)!);
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var transaction = await connection.BeginTransactionAsync();
    if (request.RoomId is { } roomId)
    {
        await using var roomCommand = new NpgsqlCommand("""
            SELECT EXISTS (
                SELECT 1 FROM restaurants,
                    jsonb_array_elements(floor_plan->'objects') AS items(item)
                WHERE item->>'id' = @room AND item->>'kind' = 'room'
            )
            """, connection, transaction);
        roomCommand.Parameters.AddWithValue("room", roomId.ToString());
        if (await roomCommand.ExecuteScalarAsync() is not true)
            return Results.ValidationProblem(new Dictionary<string, string[]> { ["roomId"] = ["El salón seleccionado no existe."] });
    }

    await using var command = new NpgsqlCommand(
        "INSERT INTO dining_tables (id, name, seats, layout_shape, layout_room_id) VALUES (@id, @name, @seats, @shape, @room) RETURNING id, name, seats, is_active, layout_shape, layout_room_id",
        connection, transaction);
    command.Parameters.AddWithValue("id", id);
    command.Parameters.AddWithValue("name", request.Name.Trim());
    command.Parameters.AddWithValue("seats", request.Seats);
    command.Parameters.AddWithValue("shape", request.Shape);
    command.Parameters.AddWithValue("room", request.RoomId is { } selectedRoom ? selectedRoom : DBNull.Value);
    try
    {
        await using var reader = await command.ExecuteReaderAsync();
        await reader.ReadAsync();
        var table = new TableResponse(reader.GetGuid(0), reader.GetString(1), reader.GetInt32(2), reader.GetBoolean(3), false, null, null, reader.GetString(4), reader.IsDBNull(5) ? null : reader.GetGuid(5));
        await reader.CloseAsync();
        await Audit.WriteAsync(connection, transaction, actorId, "table.created", "table", id);
        await transaction.CommitAsync();
        await updates.Clients.Group(TenantGroups.Workspace(principal)).SendAsync("TablesChanged");
        return Results.Created($"/api/tables/{id}", table);
    }
    catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.UniqueViolation)
    {
        return Results.Conflict(new { error = "A table with that name already exists." });
    }
}).RequireAuthorization("FloorPlanEdit");

api.MapPost("/orders", async (CreateOrderRequest request, ClaimsPrincipal user, NpgsqlDataSource db, IHubContext<KitchenHub> kitchen, IHubContext<RestaurantUpdatesHub> updates) =>
{
    if (!Enum.IsDefined(request.Type) || request.Items is null || request.Items.Count == 0 || request.Items.Count > 100)
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["order"] = ["Select a valid order type and between 1 and 100 order lines."] });
    if (request.Type == OrderType.DineIn && request.TableId is null || request.Type != OrderType.DineIn && request.TableId is not null)
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["tableId"] = ["Dine-in orders require a table; other order types must not include one."] });
    if (request.DiscountValue < 0 || request.DiscountValue > (request.DiscountType == DiscountType.Percent ? 100 : 1000000))
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["discountValue"] = ["Discount must be non-negative and a percentage cannot exceed 100."] });
    if (request.Items.Any(item => item is null))
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["items"] = ["Order lines cannot be null."] });
    if (request.Items.Any(item => item.Quantity is < 1 or > 1000 || item.Notes?.Length > 300))
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["items"] = ["Each item must have a valid quantity and notes of at most 300 characters."] });

    await using var connection = await TenantDatabase.OpenAsync(db, user);
    await using var transaction = await connection.BeginTransactionAsync();
    if (request.TableId is Guid tableId)
    {
        await using var tableCommand = new NpgsqlCommand("SELECT is_active FROM dining_tables WHERE id = @id FOR UPDATE", connection, transaction);
        tableCommand.Parameters.AddWithValue("id", tableId);
        var active = await tableCommand.ExecuteScalarAsync();
        if (active is not bool isActive || !isActive)
            return Results.ValidationProblem(new Dictionary<string, string[]> { ["tableId"] = ["The selected table is unavailable."] });
        await using var occupiedCommand = new NpgsqlCommand("SELECT EXISTS(SELECT 1 FROM orders WHERE table_id = @id AND status NOT IN ('Completed', 'Cancelled'))", connection, transaction);
        occupiedCommand.Parameters.AddWithValue("id", tableId);
        if ((bool)(await occupiedCommand.ExecuteScalarAsync())!)
            return Results.Conflict(new { error = "The selected table already has an active order." });
    }

    var itemIds = request.Items.Select(item => item.MenuItemId).Distinct().ToArray();
    await using var itemsCommand = new NpgsqlCommand("""
        SELECT id, name, price FROM menu_items WHERE id = ANY(@ids) AND is_available = true
        """, connection, transaction);
    itemsCommand.Parameters.AddWithValue("ids", itemIds);
    await using var itemsReader = await itemsCommand.ExecuteReaderAsync();
    var catalog = new Dictionary<Guid, (string Name, decimal Price)>();
    while (await itemsReader.ReadAsync())
        catalog[itemsReader.GetGuid(0)] = (itemsReader.GetString(1), itemsReader.GetDecimal(2));
    await itemsReader.CloseAsync();
    if (catalog.Count != itemIds.Length)
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["items"] = ["One or more selected menu items are unavailable."] });

    var subtotal = request.Items.Sum(item => catalog[item.MenuItemId].Price * item.Quantity);
    if (subtotal > 9_999_999_999.99m)
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["items"] = ["Order subtotal exceeds the supported maximum."] });
    var pricing = OrderPricing.Calculate(subtotal, request.DiscountType, request.DiscountValue);
    var discount = pricing.Discount;
    var total = pricing.Total;
    var orderId = Guid.NewGuid();
    var createdBy = Guid.Parse(user.FindFirstValue(JwtRegisteredClaimNames.Sub)!);
    await using (var orderCommand = new NpgsqlCommand("""
        INSERT INTO orders (id, order_type, table_id, status, subtotal, discount_type, discount_value,
            discount_amount, total, created_by)
        VALUES (@id, @type, @table, 'Pending', @subtotal, @discount_type, @discount_value, @discount, @total, @user)
        RETURNING order_number
        """, connection, transaction))
    {
        orderCommand.Parameters.AddWithValue("id", orderId);
        orderCommand.Parameters.AddWithValue("type", request.Type.ToString());
        orderCommand.Parameters.AddWithValue("table", NpgsqlDbType.Uuid, (object?)request.TableId ?? DBNull.Value);
        orderCommand.Parameters.AddWithValue("subtotal", subtotal);
        orderCommand.Parameters.AddWithValue("discount_type", NpgsqlDbType.Text, request.DiscountType is null ? DBNull.Value : request.DiscountType.Value.ToString());
        orderCommand.Parameters.AddWithValue("discount_value", request.DiscountValue);
        orderCommand.Parameters.AddWithValue("discount", discount);
        orderCommand.Parameters.AddWithValue("total", total);
        orderCommand.Parameters.AddWithValue("user", createdBy);
        var number = Convert.ToInt64(await orderCommand.ExecuteScalarAsync());
        foreach (var item in request.Items)
        {
            var catalogItem = catalog[item.MenuItemId];
            await using var lineCommand = new NpgsqlCommand("""
                INSERT INTO order_items (id, order_id, menu_item_id, item_name, quantity, unit_price, notes)
                VALUES (@id, @order, @menu_item, @name, @quantity, @price, @notes)
                """, connection, transaction);
            lineCommand.Parameters.AddWithValue("id", Guid.NewGuid());
            lineCommand.Parameters.AddWithValue("order", orderId);
            lineCommand.Parameters.AddWithValue("menu_item", item.MenuItemId);
            lineCommand.Parameters.AddWithValue("name", catalogItem.Name);
            lineCommand.Parameters.AddWithValue("quantity", item.Quantity);
            lineCommand.Parameters.AddWithValue("price", catalogItem.Price);
            lineCommand.Parameters.AddWithValue("notes", item.Notes?.Trim() ?? "");
            await lineCommand.ExecuteNonQueryAsync();
        }
        var response = new OrderResponse(orderId, number, request.Type, request.TableId, OrderStatus.Pending, subtotal, discount, total, DateTimeOffset.UtcNow, request.Items.Select(item => new OrderLineResponse(item.MenuItemId, catalog[item.MenuItemId].Name, item.Quantity, catalog[item.MenuItemId].Price, item.Notes ?? "")).ToList());
        await Audit.WriteAsync(connection, transaction, createdBy, "order.created", "order", orderId);
        await transaction.CommitAsync();
        await kitchen.Clients.Group(TenantGroups.Kitchen(user)).SendAsync("OrderCreated", response);
        await updates.Clients.Group(TenantGroups.Workspace(user)).SendAsync("OrdersChanged");
        if (request.TableId is Guid occupiedTableId)
            await updates.Clients.Group(TenantGroups.Workspace(user)).SendAsync("TableChanged", new { id = occupiedTableId, isOccupied = true });
        return Results.Created($"/api/orders/{orderId}", response);
    }
}).RequireAuthorization("Pos");

api.MapGet("/orders", async (string? status, ClaimsPrincipal principal, NpgsqlDataSource db) =>
{
    if (status is not null && !Enum.TryParse<OrderStatus>(status, true, out _))
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["status"] = ["Unknown order status."] });
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var command = new NpgsqlCommand("""
        SELECT o.id, o.order_number, o.order_type, o.table_id, o.status, o.subtotal, o.discount_amount, o.total, o.created_at,
               o.customer_name, o.customer_phone, o.fulfillment_details, o.paid_at IS NOT NULL,
               i.menu_item_id, i.item_name, i.quantity, i.unit_price, i.notes,
               o.delivery_latitude, o.delivery_longitude, r.latitude, r.longitude
        FROM orders o
        CROSS JOIN restaurants r
        LEFT JOIN order_items i ON i.order_id = o.id
        WHERE r.id = o.restaurant_id
          AND (@status IS NULL OR o.status = @status)
          AND o.status NOT IN ('Completed', 'Cancelled')
        ORDER BY o.created_at, i.item_name
        """, connection);
    command.Parameters.AddWithValue("status", NpgsqlDbType.Text, (object?)status is null ? DBNull.Value : Enum.Parse<OrderStatus>(status, true).ToString());
    await using var reader = await command.ExecuteReaderAsync();
    var orders = new Dictionary<Guid, MutableOrderResponse>();
    while (await reader.ReadAsync())
    {
        var id = reader.GetGuid(0);
        if (!orders.TryGetValue(id, out var order))
        {
            order = new MutableOrderResponse(
                id, reader.GetInt64(1), Enum.Parse<OrderType>(reader.GetString(2)),
                reader.IsDBNull(3) ? null : reader.GetGuid(3),
                Enum.Parse<OrderStatus>(reader.GetString(4)), reader.GetDecimal(5),
                reader.GetDecimal(6), reader.GetDecimal(7), reader.GetFieldValue<DateTimeOffset>(8), [],
                reader.IsDBNull(9) ? null : reader.GetString(9),
                reader.IsDBNull(10) ? null : reader.GetString(10),
                reader.GetString(11), reader.GetBoolean(12),
                reader.IsDBNull(18) ? null : reader.GetDouble(18),
                reader.IsDBNull(19) ? null : reader.GetDouble(19),
                reader.IsDBNull(20) ? null : reader.GetDouble(20),
                reader.IsDBNull(21) ? null : reader.GetDouble(21));
            orders[id] = order;
        }
        if (!reader.IsDBNull(13))
            order.Items.Add(new OrderLineResponse(reader.GetGuid(13), reader.GetString(14), reader.GetInt32(15), reader.GetDecimal(16), reader.GetString(17)));
    }
    return Results.Ok(orders.Values.Select(order => order.ToResponse()));
}).RequireAuthorization("Orders");

api.MapPatch("/orders/{id:guid}/status", async (Guid id, UpdateOrderStatusRequest request, ClaimsPrincipal principal, NpgsqlDataSource db, IHubContext<KitchenHub> kitchen, IHubContext<RestaurantUpdatesHub> updates) =>
{
    if (!Enum.IsDefined(request.Status) || request.Status is OrderStatus.Completed or OrderStatus.Cancelled)
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["status"] = ["Select Pending, Preparing, Ready, or Served."] });
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var transaction = await connection.BeginTransactionAsync();
    await using var currentCommand = new NpgsqlCommand("""
        SELECT o.status, o.order_number, EXISTS(SELECT 1 FROM payments p WHERE p.order_id = o.id), o.table_id
        FROM orders o WHERE o.id = @id FOR UPDATE
        """, connection, transaction);
    currentCommand.Parameters.AddWithValue("id", id);
    await using var currentReader = await currentCommand.ExecuteReaderAsync();
    if (!await currentReader.ReadAsync()) return Results.NotFound();
    var currentStatus = Enum.Parse<OrderStatus>(currentReader.GetString(0));
    var orderNumber = currentReader.GetInt64(1);
    var isPaid = currentReader.GetBoolean(2);
    Guid? tableId = currentReader.IsDBNull(3) ? null : currentReader.GetGuid(3);
    await currentReader.CloseAsync();
    var nextExpected = currentStatus switch
    {
        OrderStatus.Pending => OrderStatus.Preparing,
        OrderStatus.Preparing => OrderStatus.Ready,
        OrderStatus.Ready => OrderStatus.Served,
        _ => (OrderStatus?)null
    };
    if (nextExpected != request.Status)
        return Results.Conflict(new { error = $"Order must move from {currentStatus} to its next workflow status." });
    var finalStatus = request.Status == OrderStatus.Served && isPaid ? OrderStatus.Completed : request.Status;
    await using var updateCommand = new NpgsqlCommand("UPDATE orders SET status = @status WHERE id = @id", connection, transaction);
    updateCommand.Parameters.AddWithValue("status", finalStatus.ToString());
    updateCommand.Parameters.AddWithValue("id", id);
    await updateCommand.ExecuteNonQueryAsync();
    var actorId = Guid.Parse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub)!);
    await Audit.WriteAsync(connection, transaction, actorId, $"order.status_{request.Status.ToString().ToLowerInvariant()}", "order", id);
    await transaction.CommitAsync();
    await kitchen.Clients.Group(TenantGroups.Kitchen(principal)).SendAsync("OrderStatusChanged", new { id, status = request.Status });
    await updates.Clients.Group(TenantGroups.Workspace(principal)).SendAsync("OrdersChanged");
    if (finalStatus == OrderStatus.Completed)
    {
        await kitchen.Clients.Group(TenantGroups.Kitchen(principal)).SendAsync("OrderStatusChanged", new { id, status = finalStatus });
        if (tableId is Guid completedTableId)
            await updates.Clients.Group(TenantGroups.Workspace(principal)).SendAsync("TableChanged", new { id = completedTableId, isOccupied = false });
    }
    return Results.Ok(new { id, orderNumber, status = finalStatus });
}).RequireAuthorization("KitchenUpdate");

api.MapPost("/orders/{id:guid}/checkout", async (Guid id, CheckoutRequest request, ClaimsPrincipal principal, NpgsqlDataSource db, IHubContext<KitchenHub> kitchen, IHubContext<RestaurantUpdatesHub> updates) =>
{
    if (!Enum.IsDefined(request.Method))
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["method"] = ["Payment method must be Cash or Card."] });
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var transaction = await connection.BeginTransactionAsync();
    await using var command = new NpgsqlCommand("""
        SELECT o.total, o.status, p.method, p.amount, o.table_id
        FROM orders o LEFT JOIN payments p ON p.order_id = o.id
        WHERE o.id = @id FOR UPDATE OF o
        """, connection, transaction);
    command.Parameters.AddWithValue("id", id);
    await using var reader = await command.ExecuteReaderAsync();
    if (!await reader.ReadAsync()) return Results.NotFound();
    var total = reader.GetDecimal(0);
    var currentStatus = Enum.Parse<OrderStatus>(reader.GetString(1));
    var alreadyPaid = !reader.IsDBNull(2);
    var existingMethod = alreadyPaid ? Enum.Parse<PaymentMethod>(reader.GetString(2)) : (PaymentMethod?)null;
    var existingAmount = alreadyPaid ? reader.GetDecimal(3) : 0m;
    Guid? tableId = reader.IsDBNull(4) ? null : reader.GetGuid(4);
    await reader.CloseAsync();
    if (alreadyPaid)
    {
        if (currentStatus == OrderStatus.Completed && tableId is Guid completedTableId)
            await updates.Clients.Group(TenantGroups.Workspace(principal)).SendAsync("TableChanged", new { id = completedTableId, isOccupied = false });
        return Results.Ok(new { orderId = id, status = currentStatus, amount = existingAmount, method = existingMethod, alreadyRecorded = true });
    }
    if (currentStatus is OrderStatus.Completed or OrderStatus.Cancelled)
        return Results.Conflict(new { error = "This order is already closed." });
    var finalStatus = currentStatus == OrderStatus.Served ? OrderStatus.Completed : currentStatus;
    await using var updateCommand = new NpgsqlCommand(
        "UPDATE orders SET paid_at = now(), status = @status WHERE id = @id",
        connection, transaction);
    updateCommand.Parameters.AddWithValue("status", finalStatus.ToString());
    updateCommand.Parameters.AddWithValue("id", id);
    await updateCommand.ExecuteNonQueryAsync();
    await using var paymentCommand = new NpgsqlCommand(
        "INSERT INTO payments (id, order_id, method, amount) VALUES (@id, @order, @method, @amount)",
        connection, transaction);
    paymentCommand.Parameters.AddWithValue("id", Guid.NewGuid());
    paymentCommand.Parameters.AddWithValue("order", id);
    paymentCommand.Parameters.AddWithValue("method", request.Method.ToString());
    paymentCommand.Parameters.AddWithValue("amount", total);
    await paymentCommand.ExecuteNonQueryAsync();
    var actorId = Guid.Parse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub)!);
    await Audit.WriteAsync(connection, transaction, actorId, "order.checked_out", "order", id);
    await transaction.CommitAsync();
    await updates.Clients.Group(TenantGroups.Workspace(principal)).SendAsync("OrdersChanged");
    if (finalStatus == OrderStatus.Completed)
    {
        await kitchen.Clients.Group(TenantGroups.Kitchen(principal)).SendAsync("OrderStatusChanged", new { id, status = finalStatus });
        if (tableId is Guid completedTableId)
            await updates.Clients.Group(TenantGroups.Workspace(principal)).SendAsync("TableChanged", new { id = completedTableId, isOccupied = false });
    }
    return Results.Ok(new { orderId = id, status = finalStatus, amount = total, method = request.Method });
}).RequireAuthorization("Pos");

api.MapGet("/reports/daily", async (DateOnly? date, ClaimsPrincipal principal, NpgsqlDataSource db) =>
{
    var timeZoneId = app.Configuration["Reports:TimeZone"] ?? "UTC";
    TimeZoneInfo timeZone;
    try
    {
        timeZone = TimeZoneInfo.FindSystemTimeZoneById(timeZoneId);
    }
    catch (TimeZoneNotFoundException ex)
    {
        throw new InvalidOperationException($"Reports__TimeZone '{timeZoneId}' is not a valid time zone identifier.", ex);
    }
    var day = date ?? DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(DateTimeOffset.UtcNow, timeZone).DateTime);
    var startLocal = DateTime.SpecifyKind(day.ToDateTime(TimeOnly.MinValue), DateTimeKind.Unspecified);
    var endLocal = DateTime.SpecifyKind(day.AddDays(1).ToDateTime(TimeOnly.MinValue), DateTimeKind.Unspecified);
    var start = TimeZoneInfo.ConvertTimeToUtc(startLocal, timeZone);
    var end = TimeZoneInfo.ConvertTimeToUtc(endLocal, timeZone);
    await using var connection = await TenantDatabase.OpenAsync(db, principal);
    await using var command = new NpgsqlCommand("""
        SELECT COUNT(*), COALESCE(SUM(o.total), 0), COALESCE(SUM(o.discount_amount), 0),
               COALESCE(SUM(CASE WHEN p.method = 'Cash' THEN p.amount ELSE 0 END), 0),
               COALESCE(SUM(CASE WHEN p.method = 'Card' THEN p.amount ELSE 0 END), 0)
        FROM orders o LEFT JOIN payments p ON p.order_id = o.id
        WHERE o.paid_at >= @start AND o.paid_at < @end
        """, connection);
    command.Parameters.AddWithValue("start", start);
    command.Parameters.AddWithValue("end", end);
    await using var reader = await command.ExecuteReaderAsync();
    await reader.ReadAsync();
    return Results.Ok(new DailyReport(day, reader.GetInt64(0), reader.GetDecimal(1), reader.GetDecimal(2), reader.GetDecimal(3), reader.GetDecimal(4)));
}).RequireAuthorization("ReportsView");

app.MapHub<KitchenHub>("/hubs/kitchen").RequireAuthorization("KitchenDisplay");
app.MapHub<RestaurantUpdatesHub>("/hubs/updates").RequireAuthorization("Orders");
app.MapHub<PublicReservationHub>("/hubs/public-reservations");
app.Run();

public partial class Program { }

public sealed class KitchenHub : Hub
{
    public override async Task OnConnectedAsync()
    {
        var restaurantId = Guid.Parse(Context.User!.FindFirstValue("restaurant_id")!);
        await Groups.AddToGroupAsync(Context.ConnectionId, TenantGroups.Kitchen(restaurantId));
        await base.OnConnectedAsync();
    }
}

public sealed class RestaurantUpdatesHub : Hub
{
    public override async Task OnConnectedAsync()
    {
        var restaurantId = Guid.Parse(Context.User!.FindFirstValue("restaurant_id")!);
        await Groups.AddToGroupAsync(Context.ConnectionId, TenantGroups.Workspace(restaurantId));
        await base.OnConnectedAsync();
    }
}

public sealed class PublicReservationHub(NpgsqlDataSource db) : Hub
{
    public override async Task OnConnectedAsync()
    {
        if (!Guid.TryParse(Context.GetHttpContext()?.Request.Query["restaurantId"], out var restaurantId))
        {
            Context.Abort();
            return;
        }

        await using var connection = await TenantDatabase.OpenForRestaurantAsync(db, restaurantId);
        await using var command = new NpgsqlCommand("SELECT EXISTS(SELECT 1 FROM restaurants)", connection);
        if (!(bool)(await command.ExecuteScalarAsync())!)
        {
            Context.Abort();
            return;
        }

        await Groups.AddToGroupAsync(Context.ConnectionId, TenantGroups.PublicReservations(restaurantId));
        await base.OnConnectedAsync();
    }
}

static class Database
{
    public static async Task InitializeAsync(NpgsqlDataSource db)
    {
        var migrationsDirectory = Path.Combine(AppContext.BaseDirectory, "Migrations");
        var migrations = Directory.GetFiles(migrationsDirectory, "*.sql").Order(StringComparer.Ordinal).ToArray();
        if (migrations.Length == 0)
            throw new DirectoryNotFoundException($"No database migrations were found in '{migrationsDirectory}'.");
        await using var connection = await db.OpenConnectionAsync();
        foreach (var migrationPath in migrations)
        {
            await using var migration = new NpgsqlCommand(await File.ReadAllTextAsync(migrationPath), connection);
            await migration.ExecuteNonQueryAsync();
        }
    }
}

static class TenantDatabase
{
    public static Task<NpgsqlConnection> OpenAsync(NpgsqlDataSource db, ClaimsPrincipal principal)
    {
        var restaurantId = principal.FindFirstValue("restaurant_id");
        if (!Guid.TryParse(restaurantId, out var tenantId))
            throw new UnauthorizedAccessException("The session is missing a valid restaurant identity. Sign in again.");
        return OpenForRestaurantAsync(db, tenantId);
    }

    public static Task<NpgsqlConnection> OpenForLoginAsync(NpgsqlDataSource db, string username) =>
        OpenWithContextAsync(db, "", username);

    public static Task<NpgsqlConnection> OpenForRestaurantAsync(NpgsqlDataSource db, Guid restaurantId) =>
        OpenWithContextAsync(db, restaurantId.ToString(), "");

    public static Task<NpgsqlConnection> OpenForCustomerAuthAsync(NpgsqlDataSource db) =>
        OpenWithContextAsync(db, "", "", "", "true");

    public static Task<NpgsqlConnection> OpenForPublicDirectoryAsync(NpgsqlDataSource db) =>
        OpenWithContextAsync(db, "", "", "", "false");

    public static Task<NpgsqlConnection> OpenForCustomerIdentityAsync(NpgsqlDataSource db, Guid customerIdentityId) =>
        OpenWithContextAsync(db, "", "", customerIdentityId.ToString(), "false");

    public static Task<NpgsqlConnection> OpenForCustomerAsync(NpgsqlDataSource db, Guid restaurantId, Guid customerIdentityId) =>
        OpenWithContextAsync(db, restaurantId.ToString(), "", customerIdentityId.ToString(), "false");

    private static async Task<NpgsqlConnection> OpenWithContextAsync(
        NpgsqlDataSource db,
        string restaurantId,
        string username,
        string customerIdentityId = "",
        string customerAuth = "false")
    {
        var connection = await db.OpenConnectionAsync();
        try
        {
            await using var command = new NpgsqlCommand(
                """
                SELECT set_config('app.restaurant_id', @restaurant, false),
                       set_config('app.login_username', @username, false),
                       set_config('app.customer_identity_id', @identity, false),
                       set_config('app.customer_auth', @customer_auth, false)
                """,
                connection);
            command.Parameters.AddWithValue("restaurant", restaurantId);
            command.Parameters.AddWithValue("username", username);
            command.Parameters.AddWithValue("identity", customerIdentityId);
            command.Parameters.AddWithValue("customer_auth", customerAuth);
            await command.ExecuteNonQueryAsync();
            return connection;
        }
        catch
        {
            await connection.DisposeAsync();
            throw;
        }
    }
}

static class TenantGroups
{
    public static string Kitchen(ClaimsPrincipal principal) => $"restaurant:{GetId(principal)}:kitchen";
    public static string Workspace(ClaimsPrincipal principal) => $"restaurant:{GetId(principal)}:workspace";
    public static string PublicReservations(ClaimsPrincipal principal) => $"restaurant:{GetId(principal)}:public-reservations";
    public static string Kitchen(Guid restaurantId) => $"restaurant:{restaurantId}:kitchen";
    public static string Workspace(Guid restaurantId) => $"restaurant:{restaurantId}:workspace";
    public static string PublicReservations(Guid restaurantId) => $"restaurant:{restaurantId}:public-reservations";

    private static Guid GetId(ClaimsPrincipal principal) =>
        Guid.TryParse(principal.FindFirstValue("restaurant_id"), out var id)
            ? id
            : throw new UnauthorizedAccessException("The session is missing a valid restaurant identity.");
}

static class AuthToken
{
    public static string Create(Guid userId, string username, string role, Guid restaurantId, string signingKey)
    {
        return CreateToken(
            [
                new Claim(JwtRegisteredClaimNames.Sub, userId.ToString()),
                new Claim(JwtRegisteredClaimNames.UniqueName, username),
                new Claim("role", role),
                new Claim("restaurant_id", restaurantId.ToString())
            ],
            signingKey);
    }

    /// <summary>Token de 1 hora del propio administrador con los permisos de otro rol, para probar la aplicación como ese rol.</summary>
    public static string CreatePreview(Guid userId, string username, string role, Guid restaurantId, Guid previewRoleId, string signingKey) =>
        CreateToken(
            [
                new Claim(JwtRegisteredClaimNames.Sub, userId.ToString()),
                new Claim(JwtRegisteredClaimNames.UniqueName, username),
                new Claim("role", role),
                new Claim("restaurant_id", restaurantId.ToString()),
                new Claim("preview_role_id", previewRoleId.ToString())
            ],
            signingKey,
            TimeSpan.FromHours(1));

    public static string CreateCustomer(Guid customerIdentityId, string email, string signingKey) =>
        CreateToken(
            [
                new Claim(JwtRegisteredClaimNames.Sub, customerIdentityId.ToString()),
                new Claim(JwtRegisteredClaimNames.UniqueName, email),
                new Claim("role", "Customer")
            ],
            signingKey);

    private static string CreateToken(IEnumerable<Claim> claims, string signingKey, TimeSpan? lifetime = null)
    {
        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(signingKey));
        var token = new JwtSecurityToken(
            issuer: "mesa-cloud",
            audience: "mesa-cloud-pwa",
            claims: claims,
            expires: DateTime.UtcNow.Add(lifetime ?? TimeSpan.FromHours(8)),
            signingCredentials: new SigningCredentials(key, SecurityAlgorithms.HmacSha256));
        return new JwtSecurityTokenHandler().WriteToken(token);
    }
}

public static class AccountIdentity
{
    public static string NormalizeUsername(string? username) => username?.Trim() ?? "";
    public static bool IsValidUsername(string username) =>
        username.Length is >= 3 and <= 80 &&
        username.All(character => char.IsAsciiLetterOrDigit(character) || character is '.' or '-' or '_');
}

public static class GeoCoordinateRules
{
    public static bool IsValidPair(double? latitude, double? longitude) =>
        latitude is null && longitude is null ||
        latitude is double lat && longitude is double lon &&
        double.IsFinite(lat) && double.IsFinite(lon) &&
        lat is >= -90 and <= 90 && lon is >= -180 and <= 180;
}

public static class CustomerContactRules
{
    public static string NormalizePhone(string? phone)
    {
        var value = phone?.Trim() ?? "";
        var digits = string.Concat(value.Where(char.IsAsciiDigit));
        return value.StartsWith('+') ? $"+{digits}" : digits;
    }

    public static bool IsValidPhone(string? phone)
    {
        var value = phone?.Trim() ?? "";
        var digitCount = value.Count(char.IsAsciiDigit);
        return digitCount is >= 7 and <= 15 &&
            value.All(character => char.IsAsciiDigit(character) || character is '+' or ' ' or '-' or '(' or ')' or '.') &&
            value.Count(character => character == '+') <= 1 &&
            (value.IndexOf('+') is -1 or 0);
    }
}

public enum TableReservationCheck { Ok, NotFound, OverCapacity, Busy }

public static class ReservationDuplicates
{
    public static async Task<bool> ExistsAsync(
        NpgsqlConnection connection,
        NpgsqlTransaction transaction,
        Guid? customerIdentityId,
        string phone,
        DateTimeOffset requestedAt,
        Guid? tableId)
    {
        var lockKey = $"reservation|{tableId?.ToString() ?? "none"}|{customerIdentityId?.ToString() ?? phone}|{requestedAt.UtcTicks}";
        await using (var lockCommand = new NpgsqlCommand(
            "SELECT pg_advisory_xact_lock(hashtext(@key))", connection, transaction))
        {
            lockCommand.Parameters.AddWithValue("key", lockKey);
            await lockCommand.ExecuteScalarAsync();
        }

        await using var command = new NpgsqlCommand("""
            SELECT EXISTS(
                SELECT 1
                FROM customer_reservations r
                WHERE r.status = 'Confirmed'
                  AND r.requested_at = @requested_at
                  AND r.table_id IS NOT DISTINCT FROM @table_id
                  AND (
                    (@identity_id IS NOT NULL AND r.customer_identity_id = @identity_id)
                    OR (@identity_id IS NULL AND r.customer_phone = @phone)
                  )
            )
            """, connection, transaction);
        command.Parameters.AddWithValue("requested_at", requestedAt.ToUniversalTime());
        // Tipos explícitos: un NULL sin tipo en "@identity_id IS NOT NULL" falla con 42P08.
        command.Parameters.Add(new NpgsqlParameter("table_id", NpgsqlDbType.Uuid) { Value = (object?)tableId ?? DBNull.Value });
        command.Parameters.Add(new NpgsqlParameter("identity_id", NpgsqlDbType.Uuid) { Value = (object?)customerIdentityId ?? DBNull.Value });
        command.Parameters.Add(new NpgsqlParameter("phone", NpgsqlDbType.Text) { Value = phone });
        return (bool)(await command.ExecuteScalarAsync())!;
    }
}

public static class ReservationTableLocks
{
    public static async Task<string?> AcquireAsync(
        NpgsqlConnection connection, Guid tableId, DateTimeOffset requestedAt, string ownerKey)
    {
        await using var transaction = await connection.BeginTransactionAsync();
        await using (var tableCommand = new NpgsqlCommand("""
            SELECT t.manually_occupied OR EXISTS(
                SELECT 1 FROM orders o
                WHERE o.table_id = t.id
                  AND o.status NOT IN ('Completed', 'Cancelled')
            )
            FROM dining_tables t
            WHERE t.id = @table_id AND t.is_active = true AND t.layout_visible = true
            FOR UPDATE
            """, connection, transaction))
        {
            tableCommand.Parameters.AddWithValue("table_id", tableId);
            var occupied = await tableCommand.ExecuteScalarAsync();
            if (occupied is null)
                return "La mesa ya no está disponible.";
            if ((bool)occupied)
                return "La mesa está ocupada por un pedido y no se puede reservar en este momento.";
        }

        await using (var cleanupCommand = new NpgsqlCommand("""
            DELETE FROM reservation_table_locks
            WHERE table_id = @table_id AND expires_at <= now()
            """, connection, transaction))
        {
            cleanupCommand.Parameters.AddWithValue("table_id", tableId);
            await cleanupCommand.ExecuteNonQueryAsync();
        }

        await using (var reservationCommand = new NpgsqlCommand("""
            SELECT EXISTS(
                SELECT 1 FROM customer_reservations r
                WHERE r.table_id = @table_id
                  AND r.status = 'Confirmed'
                  AND r.requested_at + interval '1 hour' >= @requested_at - interval '1 hour'
                  AND r.requested_at - interval '1 hour' <= @requested_at + interval '1 hour'
            )
            """, connection, transaction))
        {
            reservationCommand.Parameters.AddWithValue("table_id", tableId);
            reservationCommand.Parameters.AddWithValue("requested_at", requestedAt);
            if ((bool)(await reservationCommand.ExecuteScalarAsync())!)
                return "Esta mesa ya tiene una reserva que se cruza con ese horario. Cambia la fecha u hora para continuar.";
        }

        await using (var lockCommand = new NpgsqlCommand("""
            SELECT EXISTS(
                SELECT 1 FROM reservation_table_locks l
                WHERE l.table_id = @table_id
                  AND l.owner_key <> @owner
                  AND l.expires_at > now()
                  AND l.requested_at + interval '1 hour' >= @requested_at - interval '1 hour'
                  AND l.requested_at - interval '1 hour' <= @requested_at + interval '1 hour'
            )
            """, connection, transaction))
        {
            lockCommand.Parameters.AddWithValue("table_id", tableId);
            lockCommand.Parameters.AddWithValue("owner", ownerKey);
            lockCommand.Parameters.AddWithValue("requested_at", requestedAt);
            if ((bool)(await lockCommand.ExecuteScalarAsync())!)
                return "Otro cliente está seleccionando esta mesa para un horario que se cruza con el elegido.";
        }

        await using var command = new NpgsqlCommand("""
            INSERT INTO reservation_table_locks (table_id, owner_key, requested_at, expires_at)
            VALUES (@table_id, @owner, @requested_at, now() + interval '5 minutes')
            ON CONFLICT (table_id, owner_key) DO UPDATE
            SET owner_key = EXCLUDED.owner_key,
                requested_at = EXCLUDED.requested_at,
                expires_at = EXCLUDED.expires_at
            RETURNING owner_key
            """, connection, transaction);
        command.Parameters.AddWithValue("table_id", tableId);
        command.Parameters.AddWithValue("owner", ownerKey);
        command.Parameters.AddWithValue("requested_at", requestedAt);
        var returnedOwner = await command.ExecuteScalarAsync() as string;
        if (!string.Equals(returnedOwner, ownerKey, StringComparison.Ordinal))
            throw new InvalidOperationException("The reservation table lock was not stored for its owner.");
        await transaction.CommitAsync();
        return null;
    }

    public static async Task<bool> HasOtherActiveLockAsync(
        NpgsqlConnection connection,
        Guid tableId,
        DateTimeOffset requestedAt,
        string ownerKey,
        NpgsqlTransaction? transaction = null)
    {
        await using var command = new NpgsqlCommand("""
            SELECT EXISTS(
                SELECT 1 FROM reservation_table_locks l
                WHERE l.table_id = @table_id
                  AND l.owner_key <> @owner
                  AND l.expires_at > now()
                  AND l.requested_at + interval '1 hour' >= @requested_at - interval '1 hour'
                  AND l.requested_at - interval '1 hour' <= @requested_at + interval '1 hour'
            )
            """, connection, transaction);
        command.Parameters.AddWithValue("table_id", tableId);
        command.Parameters.AddWithValue("owner", ownerKey);
        command.Parameters.AddWithValue("requested_at", requestedAt);
        return (bool)(await command.ExecuteScalarAsync())!;
    }

    public static async Task<bool> RenewAsync(NpgsqlConnection connection, Guid tableId, string ownerKey)
    {
        await using var command = new NpgsqlCommand("""
            UPDATE reservation_table_locks
            SET expires_at = now() + interval '5 minutes'
            WHERE table_id = @table_id
              AND owner_key = @owner
              AND expires_at > now()
            """, connection);
        command.Parameters.AddWithValue("table_id", tableId);
        command.Parameters.AddWithValue("owner", ownerKey);
        return await command.ExecuteNonQueryAsync() > 0;
    }

    public static async Task ReleaseAsync(
        NpgsqlConnection connection,
        Guid tableId,
        string ownerKey,
        DateTimeOffset? requestedAt = null,
        NpgsqlTransaction? transaction = null)
    {
        await using var command = new NpgsqlCommand("""
            DELETE FROM reservation_table_locks
            WHERE table_id = @table_id
              AND owner_key = @owner
              AND (@requested_at IS NULL OR requested_at = @requested_at)
            """, connection, transaction);
        command.Parameters.AddWithValue("table_id", tableId);
        command.Parameters.AddWithValue("owner", ownerKey);
        command.Parameters.Add(new NpgsqlParameter("requested_at", NpgsqlDbType.TimestampTz)
        {
            Value = (object?)requestedAt ?? DBNull.Value
        });
        await command.ExecuteNonQueryAsync();
    }
}

public static class ReservationTables
{
    // Una reserva bloquea la mesa desde 1 h antes hasta 1 h después; dos reservas chocan si esos bloques se cruzan.
    public static async Task<TableReservationCheck> CheckAsync(
        NpgsqlConnection connection, NpgsqlTransaction? transaction, Guid tableId,
        DateTimeOffset requestedAt, int partySize, bool lockRow)
    {
        await using var command = new NpgsqlCommand($"""
            SELECT t.seats,
                   t.manually_occupied OR EXISTS(
                       SELECT 1 FROM orders o
                       WHERE o.table_id = t.id
                         AND o.status <> 'Completed'
                         AND o.status <> 'Cancelled'
                   ),
                   EXISTS(
                       SELECT 1 FROM customer_reservations r
                       WHERE r.table_id = t.id
                         AND r.status = 'Confirmed'
                         AND r.requested_at + interval '1 hour' >= @requested_at - interval '1 hour'
                         AND r.requested_at - interval '1 hour' <= @requested_at + interval '1 hour'
                   )
            FROM dining_tables t
            WHERE t.id = @table_id
              AND t.is_active = true
              AND t.layout_visible = true
            {(lockRow ? "FOR UPDATE" : "")}
            """, connection, transaction);
        command.Parameters.AddWithValue("table_id", tableId);
        command.Parameters.AddWithValue("requested_at", requestedAt);
        await using var reader = await command.ExecuteReaderAsync();
        if (!await reader.ReadAsync())
            return TableReservationCheck.NotFound;
        if (partySize > reader.GetInt32(0))
            return TableReservationCheck.OverCapacity;
        return reader.GetBoolean(1) || reader.GetBoolean(2) ? TableReservationCheck.Busy : TableReservationCheck.Ok;
    }
}

public static class StaffReservationRules
{
    public static string? Validate(string name, string? phone, int partySize, DateTimeOffset requestedAt, string notes, DateTimeOffset now)
    {
        if (string.IsNullOrWhiteSpace(name) || name.Length > 120)
            return "Indica el nombre de quien reserva.";
        if (!CustomerContactRules.IsValidPhone(phone))
            return "Indica un teléfono válido.";
        if (partySize is < 1 or > 20)
            return "Indica entre 1 y 20 personas.";
        if (notes.Length > 500)
            return "Las notas no pueden superar 500 caracteres.";
        if (requestedAt < now.AddMinutes(-5) || requestedAt > now.AddDays(180))
            return "Elige una fecha desde ahora hasta 6 meses.";
        return null;
    }
}

public static class FloorPlanPlacementRules
{
    public static (int X, int Y)? FindAvailablePosition(IEnumerable<(int X, int Y)> occupied)
    {
        var existing = occupied.ToList();
        foreach (var index in Enumerable.Range(0, 200))
        {
            var candidate = (X: 42 + index % 5 * 205, Y: 42 + index / 5 * 160);
            if (existing.All(table =>
                Math.Abs(candidate.X - table.X) >= 140 || Math.Abs(candidate.Y - table.Y) >= 130))
                return candidate;
        }
        return null;
    }
}

public static class Permissions
{
    public const string Admin = "admin";
    public const string Pos = "pos";
    public const string TablesOccupy = "tables.occupy";
    public const string ReservationsTable = "reservations.table";
    public const string ReservationsManage = "reservations.manage";
    public const string FloorPlanEdit = "floorplan.edit";
    public const string KitchenView = "kitchen.view";
    public const string KitchenUpdate = "kitchen.update";
    public const string ReportsView = "reports.view";
    public const string CustomersView = "customers.view";
    public const string MenuEdit = "menu.edit";

    public static readonly string[] All =
    [
        Pos, TablesOccupy, ReservationsTable, ReservationsManage, FloorPlanEdit,
        KitchenView, KitchenUpdate, ReportsView, CustomersView, MenuEdit
    ];

    /// <summary>Permisos de partida de los roles de siempre (el Administrador siempre tiene todos).</summary>
    public static string[] DefaultsFor(string role) => role switch
    {
        "Administrator" => All,
        "Manager" => [ReservationsTable, ReservationsManage, KitchenView, ReportsView, CustomersView],
        "Cashier" => [Pos, TablesOccupy, ReservationsTable],
        "Kitchen" => [KitchenView, KitchenUpdate],
        _ => []
    };

    /// <summary>Valida y completa los permisos pedidos; devuelve null si hay alguno desconocido.</summary>
    public static string[]? Normalize(IEnumerable<string>? requested)
    {
        var set = new HashSet<string>(StringComparer.Ordinal);
        foreach (var permission in requested ?? [])
        {
            if (!All.Contains(permission)) return null;
            set.Add(permission);
        }
        if (set.Contains(KitchenUpdate)) set.Add(KitchenView);
        if (set.Contains(ReservationsManage)) set.Add(ReservationsTable);
        return All.Where(set.Contains).ToArray();
    }
}

public sealed record UserAccess(string Role, string RoleName, Guid? RoleId, string[] Permissions)
{
    public static async Task<UserAccess?> LoadAsync(NpgsqlConnection connection, Guid userId, Guid? previewRoleId = null)
    {
        if (previewRoleId is not null)
        {
            // Vista previa: solo la puede tener alguien que siga siendo Administrador, y nunca con el rol Administrador.
            await using var preview = new NpgsqlCommand("""
                SELECT r.system_key, r.name, r.permissions FROM roles r
                WHERE r.id = @role AND r.system_key IS DISTINCT FROM 'Administrator'
                  AND EXISTS (SELECT 1 FROM app_users u WHERE u.id = @user AND u.role = 'Administrator' AND u.is_active)
                """, connection);
            preview.Parameters.AddWithValue("role", previewRoleId.Value);
            preview.Parameters.AddWithValue("user", userId);
            await using var previewReader = await preview.ExecuteReaderAsync();
            if (!await previewReader.ReadAsync()) return null;
            var previewKey = previewReader.IsDBNull(0) ? "Staff" : previewReader.GetString(0);
            return new UserAccess(previewKey, previewReader.GetString(1), previewRoleId, previewReader.GetFieldValue<string[]>(2));
        }
        await using var command = new NpgsqlCommand("""
            SELECT u.role, u.role_id, COALESCE(r.name, s.name), COALESCE(r.permissions, s.permissions)
            FROM app_users u
            LEFT JOIN roles r ON r.id = u.role_id
            LEFT JOIN roles s ON u.role_id IS NULL AND s.system_key = u.role
            WHERE u.id = @id AND u.is_active
            """, connection);
        command.Parameters.AddWithValue("id", userId);
        await using var reader = await command.ExecuteReaderAsync();
        if (!await reader.ReadAsync()) return null;
        var role = reader.GetString(0);
        var roleId = reader.IsDBNull(1) ? (Guid?)null : reader.GetGuid(1);
        var roleName = reader.IsDBNull(2) ? role : reader.GetString(2);
        var stored = reader.IsDBNull(3) ? null : reader.GetFieldValue<string[]>(3);
        var permissions = role == "Administrator" ? global::Permissions.All : stored ?? global::Permissions.DefaultsFor(role);
        return new UserAccess(role, roleName, roleId, permissions);
    }
}

static class PermissionCache
{
    private static readonly System.Collections.Concurrent.ConcurrentDictionary<(Guid User, Guid? Preview), (DateTime Expires, UserAccess? Access)> Entries = new();
    public static void Clear() => Entries.Clear();

    public static async Task<UserAccess?> GetAsync(NpgsqlDataSource db, Guid restaurantId, Guid userId, Guid? previewRoleId = null)
    {
        if (Entries.TryGetValue((userId, previewRoleId), out var entry) && entry.Expires > DateTime.UtcNow) return entry.Access;
        await using var connection = await TenantDatabase.OpenForRestaurantAsync(db, restaurantId);
        var access = await UserAccess.LoadAsync(connection, userId, previewRoleId);
        Entries[(userId, previewRoleId)] = (DateTime.UtcNow.AddSeconds(10), access);
        return access;
    }
}

sealed class PermissionClaimsTransformation(NpgsqlDataSource db) : IClaimsTransformation
{
    public async Task<ClaimsPrincipal> TransformAsync(ClaimsPrincipal principal)
    {
        if (principal.Identity?.IsAuthenticated != true || principal.HasClaim("perm_loaded", "1")) return principal;
        if (principal.FindFirstValue("role") == "Customer") return principal;
        if (!Guid.TryParse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub), out var userId) ||
            !Guid.TryParse(principal.FindFirstValue("restaurant_id"), out var restaurantId))
            return principal;
        Guid? previewRoleId = Guid.TryParse(principal.FindFirstValue("preview_role_id"), out var preview) ? preview : null;
        var access = await PermissionCache.GetAsync(db, restaurantId, userId, previewRoleId);
        if (access is null) return principal;
        var identity = new ClaimsIdentity();
        identity.AddClaim(new Claim("perm_loaded", "1"));
        identity.AddClaim(new Claim("staff", "1"));
        foreach (var permission in access.Permissions) identity.AddClaim(new Claim("perm", permission));
        if (access.Role == "Administrator") identity.AddClaim(new Claim("perm", Permissions.Admin));
        principal.AddIdentity(identity);
        return principal;
    }
}

public sealed record RoleAssignmentResult(string Role, Guid? RoleId);

static class RoleAssignment
{
    /// <summary>Resuelve el rol pedido sin salir del restaurante (RLS filtra la consulta; la llave foránea no lo haría).</summary>
    public static async Task<RoleAssignmentResult?> ResolveAsync(NpgsqlConnection connection, NpgsqlTransaction transaction, string? role, Guid? roleId)
    {
        if (roleId is null)
            return Enum.TryParse<UserRole>(role, true, out var parsed) && Enum.IsDefined(parsed) ? new RoleAssignmentResult(parsed.ToString(), null) : null;
        await using var command = new NpgsqlCommand("SELECT system_key FROM roles WHERE id = @id", connection, transaction);
        command.Parameters.AddWithValue("id", roleId.Value);
        await using var reader = await command.ExecuteReaderAsync();
        if (!await reader.ReadAsync()) return null;
        return reader.IsDBNull(0) ? new RoleAssignmentResult("Staff", roleId) : new RoleAssignmentResult(reader.GetString(0), null);
    }
}

static class RoleStore
{
    public static async Task EnsureSystemRolesAsync(NpgsqlConnection connection)
    {
        foreach (var key in new[] { "Administrator", "Manager", "Cashier", "Kitchen" })
        {
            await using var command = new NpgsqlCommand("""
                INSERT INTO roles (id, name, system_key, permissions) VALUES (@id, @key, @key, @permissions)
                ON CONFLICT DO NOTHING
                """, connection);
            command.Parameters.AddWithValue("id", Guid.NewGuid());
            command.Parameters.AddWithValue("key", key);
            command.Parameters.AddWithValue("permissions", NpgsqlDbType.Array | NpgsqlDbType.Text, Permissions.DefaultsFor(key));
            await command.ExecuteNonQueryAsync();
        }
    }
}

public sealed record EmailMessage(string To, string Subject, string Body);

/// <summary>Configuración SMTP (Smtp__Host, Smtp__Port, Smtp__User, Smtp__Password, Smtp__From, Smtp__FromName, Smtp__EnableSsl). Sin Smtp__Host el envío queda desactivado.</summary>
public sealed class EmailSettings
{
    public string Host { get; init; } = "";
    public int Port { get; init; } = 587;
    public string User { get; init; } = "";
    public string Password { get; init; } = "";
    public string From { get; init; } = "";
    public string FromName { get; init; } = "Mesa Cloud";
    public bool EnableSsl { get; init; } = true;
    public TimeZoneInfo TimeZone { get; init; } = TimeZoneInfo.Utc;
    public bool Enabled => !string.IsNullOrWhiteSpace(Host) && ContactEmailRules.TryNormalize(From, out var from) && from is not null;

    public static EmailSettings FromConfiguration(IConfiguration config)
    {
        var timeZone = TimeZoneInfo.Utc;
        try { timeZone = TimeZoneInfo.FindSystemTimeZoneById(config["Reports:TimeZone"] ?? "UTC"); } catch (TimeZoneNotFoundException) { }
        return new EmailSettings
        {
            Host = config["Smtp:Host"] ?? "",
            Port = int.TryParse(config["Smtp:Port"], out var port) ? port : 587,
            User = config["Smtp:User"] ?? "",
            Password = config["Smtp:Password"] ?? "",
            From = config["Smtp:From"] ?? "",
            FromName = string.IsNullOrWhiteSpace(config["Smtp:FromName"]) ? "Mesa Cloud" : config["Smtp:FromName"]!,
            EnableSsl = !bool.TryParse(config["Smtp:EnableSsl"], out var ssl) || ssl,
            TimeZone = timeZone
        };
    }
}

/// <summary>Cola en memoria: los endpoints encolan y un servicio en segundo plano envía, así un fallo de SMTP nunca rompe una reserva.</summary>
public sealed class EmailQueue(EmailSettings settings)
{
    private readonly System.Threading.Channels.Channel<EmailMessage> channel =
        System.Threading.Channels.Channel.CreateBounded<EmailMessage>(new System.Threading.Channels.BoundedChannelOptions(500)
        {
            FullMode = System.Threading.Channels.BoundedChannelFullMode.DropWrite
        });
    public EmailSettings Settings => settings;
    public System.Threading.Channels.ChannelReader<EmailMessage> Reader => channel.Reader;
    public void Enqueue(EmailMessage message)
    {
        if (settings.Enabled) channel.Writer.TryWrite(message);
    }
}

sealed class EmailWorker(EmailQueue queue, ILogger<EmailWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var settings = queue.Settings;
        if (!settings.Enabled)
        {
            logger.LogInformation("Correo desactivado: configura Smtp__Host y Smtp__From para avisar a los clientes de sus reservas.");
            return;
        }
        await foreach (var message in queue.Reader.ReadAllAsync(stoppingToken))
        {
            for (var attempt = 1; attempt <= 3; attempt++)
            {
                try
                {
                    // MailKit maneja bien STARTTLS/AUTH con proveedores como Brevo (System.Net.Mail fallaba con "authenticate first").
                    var security = settings.Port == 465
                        ? MailKit.Security.SecureSocketOptions.SslOnConnect
                        : settings.EnableSsl ? MailKit.Security.SecureSocketOptions.StartTls : MailKit.Security.SecureSocketOptions.None;
                    using var client = new MailKit.Net.Smtp.SmtpClient { Timeout = 15_000 };
                    await client.ConnectAsync(settings.Host, settings.Port, security, stoppingToken);
                    if (!string.IsNullOrEmpty(settings.User))
                        await client.AuthenticateAsync(settings.User, settings.Password, stoppingToken);
                    var mail = new MimeKit.MimeMessage { Subject = message.Subject, Body = new MimeKit.TextPart("plain") { Text = message.Body } };
                    mail.From.Add(new MimeKit.MailboxAddress(settings.FromName, settings.From));
                    mail.To.Add(MimeKit.MailboxAddress.Parse(message.To));
                    await client.SendAsync(mail, stoppingToken);
                    await client.DisconnectAsync(true, stoppingToken);
                    break;
                }
                catch (Exception ex) when (ex is not OperationCanceledException)
                {
                    logger.LogWarning(ex, "No se pudo enviar el correo de reserva (intento {Attempt} de 3).", attempt);
                    if (attempt < 3) await Task.Delay(TimeSpan.FromSeconds(attempt * 3), stoppingToken);
                }
            }
        }
    }
}

public static class ContactEmailRules
{
    /// <summary>Vacío es válido (el correo es opcional); un texto que no es una dirección simple no lo es.</summary>
    public static bool TryNormalize(string? raw, out string? email)
    {
        email = null;
        var value = raw?.Trim();
        if (string.IsNullOrEmpty(value)) return true;
        if (value.Length is < 3 or > 254 || value.Any(c => char.IsWhiteSpace(c) || char.IsControl(c) || c is '<' or '>' or ',' or ';' or '"')) return false;
        if (!MailAddress.TryCreate(value, out var address) || address.Address != value || !address.Host.Contains('.')) return false;
        email = value;
        return true;
    }
}

public sealed record ReservationEmailData(string Name, string? Email, DateTimeOffset RequestedAt, int PartySize, string? TableName, string Notes, string RestaurantName, string? TimeZone = null);

public static class ReservationEmails
{
    private static readonly System.Globalization.CultureInfo Spanish = new("es");

    /// <summary>Texto del aviso según el estado nuevo de la reserva; null si ese estado no genera correo.</summary>
    public static EmailMessage? Build(string status, ReservationEmailData data, TimeZoneInfo timeZone)
    {
        if (string.IsNullOrEmpty(data.Email)) return null;
        var local = TimeZoneInfo.ConvertTime(data.RequestedAt, ValidZoneId(data.TimeZone) is { } id ? TimeZoneInfo.FindSystemTimeZoneById(id) : timeZone);
        var when = local.ToString("dddd d 'de' MMMM 'de' yyyy, HH:mm", Spanish);
        var restaurant = Clean(data.RestaurantName);
        var details = $"Fecha y hora: {when}\nPersonas: {data.PartySize}" +
            (string.IsNullOrWhiteSpace(data.TableName) ? "" : $"\nMesa: {data.TableName}") +
            (string.IsNullOrWhiteSpace(data.Notes) ? "" : $"\nNotas: {data.Notes}");
        var (subject, intro, outro) = status switch
        {
            "Confirmed" => ($"Reserva confirmada · {restaurant}", $"Tu reserva en {restaurant} está confirmada.", "Te esperamos. Si no puedes asistir, avísale al restaurante."),
            "Declined" => ($"Reserva no aceptada · {restaurant}", $"Lo sentimos: {restaurant} no pudo aceptar tu reserva.", "Puedes intentar con otra fecha u hora."),
            "Cancelled" => ($"Reserva cancelada · {restaurant}", $"Tu reserva en {restaurant} fue cancelada.", "Si necesitas otra, puedes hacerla de nuevo desde el menú del restaurante."),
            _ => ("", "", "")
        };
        if (subject.Length == 0) return null;
        return new EmailMessage(data.Email, subject, $"Hola {Clean(data.Name)},\n\n{intro}\n\n{details}\n\n{outro}\n\n— {restaurant}");
    }

    /// <summary>Devuelve el identificador IANA si el servidor lo reconoce; null en cualquier otro caso.</summary>
    public static string? ValidZoneId(string? id)
    {
        var value = id?.Trim();
        if (string.IsNullOrEmpty(value) || value.Length > 64) return null;
        try { TimeZoneInfo.FindSystemTimeZoneById(value); return value; }
        catch (Exception ex) when (ex is TimeZoneNotFoundException or InvalidTimeZoneException) { return null; }
    }

    /// <summary>Evita saltos de línea en asuntos y cabeceras.</summary>
    private static string Clean(string value) => string.Join(' ', value.Split(['\r', '\n'], StringSplitOptions.RemoveEmptyEntries)).Trim();

    /// <summary>Carga la reserva y encola el aviso; nunca lanza (el correo no debe romper la operación).</summary>
    public static async Task NotifyAsync(NpgsqlConnection connection, Guid reservationId, string status, EmailQueue queue)
    {
        if (!queue.Settings.Enabled) return;
        try
        {
            await using var command = new NpgsqlCommand("""
                SELECT r.customer_name, r.contact_email, r.requested_at, r.party_size, t.name, r.notes,
                       (SELECT name FROM restaurants WHERE id = r.restaurant_id), r.time_zone
                FROM customer_reservations r LEFT JOIN dining_tables t ON t.id = r.table_id
                WHERE r.id = @id
                """, connection);
            command.Parameters.AddWithValue("id", reservationId);
            await using var reader = await command.ExecuteReaderAsync();
            if (!await reader.ReadAsync() || reader.IsDBNull(1)) return;
            var data = new ReservationEmailData(
                reader.GetString(0), reader.GetString(1), reader.GetFieldValue<DateTimeOffset>(2), reader.GetInt32(3),
                reader.IsDBNull(4) ? null : reader.GetString(4), reader.GetString(5), reader.IsDBNull(6) ? "el restaurante" : reader.GetString(6),
                reader.IsDBNull(7) ? null : reader.GetString(7));
            var message = Build(status, data, queue.Settings.TimeZone);
            if (message is not null) queue.Enqueue(message);
        }
        catch (Exception)
        {
            // Sin correo, la reserva igualmente queda registrada.
        }
    }
}

static class Audit
{
    public static async Task WriteAsync(NpgsqlConnection connection, NpgsqlTransaction transaction, Guid actorId, string action, string entity, Guid entityId)
    {
        await using var command = new NpgsqlCommand("""
            INSERT INTO activity_logs (id, actor_id, action, entity, entity_id)
            VALUES (@id, @actor, @action, @entity, @entity_id)
            """, connection, transaction);
        command.Parameters.AddWithValue("id", Guid.NewGuid());
        command.Parameters.AddWithValue("actor", actorId);
        command.Parameters.AddWithValue("action", action);
        command.Parameters.AddWithValue("entity", entity);
        command.Parameters.AddWithValue("entity_id", entityId);
        await command.ExecuteNonQueryAsync();
    }
}

public static class PasswordHash
{
    private const int Iterations = 210_000;

    public static string Create(string password)
    {
        var salt = RandomNumberGenerator.GetBytes(16);
        var hash = Rfc2898DeriveBytes.Pbkdf2(password, salt, Iterations, HashAlgorithmName.SHA256, 32);
        return $"{Iterations}.{Convert.ToBase64String(salt)}.{Convert.ToBase64String(hash)}";
    }

    public static bool Verify(string password, string encoded)
    {
        var parts = encoded.Split('.');
        if (parts.Length != 3 || !int.TryParse(parts[0], out var iterations) || iterations < 100_000 || iterations > 1_000_000)
            return false;
        try
        {
            var salt = Convert.FromBase64String(parts[1]);
            var expected = Convert.FromBase64String(parts[2]);
            var actual = Rfc2898DeriveBytes.Pbkdf2(password, salt, iterations, HashAlgorithmName.SHA256, expected.Length);
            return CryptographicOperations.FixedTimeEquals(actual, expected);
        }
        catch (FormatException)
        {
            return false;
        }
    }
}

public static class CustomerAccountRules
{
    public static string NormalizeEmail(string? email) => email?.Trim().ToLowerInvariant() ?? "";
    public static bool IsValidPassword(string? password) => password is { Length: >= 12 and <= 256 };

    public static bool IsValidEmail(string? email)
    {
        if (string.IsNullOrWhiteSpace(email) || email.Length > 254)
            return false;
        try
        {
            return new MailAddress(email).Address.Equals(email, StringComparison.OrdinalIgnoreCase);
        }
        catch (FormatException)
        {
            return false;
        }
    }
}

public static class CustomerSearchAreaRules
{
    public static string Normalize(string? value) => value?.Trim() ?? "";

    public static bool IsValid(string? city, string? department, string? country) =>
        IsValidRequiredPart(city) && IsValidOptionalPart(department) && IsValidRequiredPart(country);

    private static bool IsValidRequiredPart(string? value) =>
        !string.IsNullOrWhiteSpace(value) && value.Trim().Length <= 120;

    private static bool IsValidOptionalPart(string? value) =>
        string.IsNullOrWhiteSpace(value) || value.Trim().Length <= 120;
}

static class PublicOrderIdempotency
{
    public static bool TryGetSubmissionId(HttpRequest request, out Guid? submissionId)
    {
        submissionId = null;
        if (!request.Headers.TryGetValue("Idempotency-Key", out var values))
            return true;
        if (values.Count != 1 || !Guid.TryParse(values[0], out var parsedSubmissionId))
            return false;
        submissionId = parsedSubmissionId;
        return true;
    }

    public static async Task LockAsync(NpgsqlConnection connection, NpgsqlTransaction transaction, Guid submissionId)
    {
        await using var command = new NpgsqlCommand(
            "SELECT pg_advisory_xact_lock(hashtextextended(@submission, 0))",
            connection,
            transaction);
        command.Parameters.AddWithValue("submission", submissionId.ToString());
        await command.ExecuteNonQueryAsync();
    }

    public static async Task<OrderResponse?> FindAsync(
        NpgsqlConnection connection,
        NpgsqlTransaction transaction,
        Guid submissionId,
        Guid? customerIdentityId)
    {
        await using var command = new NpgsqlCommand("""
            SELECT o.id, o.order_number, o.order_type, o.table_id, o.status, o.subtotal,
                   o.discount_amount, o.total, o.created_at, o.customer_name, o.customer_phone,
                   o.fulfillment_details, o.paid_at IS NOT NULL,
                   i.menu_item_id, i.item_name, i.quantity, i.unit_price, i.notes,
                   o.delivery_latitude, o.delivery_longitude, r.latitude, r.longitude
            FROM orders o
            CROSS JOIN restaurants r
            LEFT JOIN order_items i ON i.order_id = o.id
            WHERE o.public_submission_id = @submission
              AND o.customer_identity_id IS NOT DISTINCT FROM @identity
              AND o.customer_account_id IS NULL
              AND r.id = o.restaurant_id
            ORDER BY i.item_name
            """, connection, transaction);
        command.Parameters.AddWithValue("submission", submissionId);
        command.Parameters.Add(new NpgsqlParameter("identity", NpgsqlDbType.Uuid)
        {
            Value = (object?)customerIdentityId ?? DBNull.Value
        });
        await using var reader = await command.ExecuteReaderAsync();
        MutableOrderResponse? order = null;
        while (await reader.ReadAsync())
        {
            if (order is null)
            {
                order = new MutableOrderResponse(
                    reader.GetGuid(0), reader.GetInt64(1), Enum.Parse<OrderType>(reader.GetString(2)),
                    reader.IsDBNull(3) ? null : reader.GetGuid(3),
                    Enum.Parse<OrderStatus>(reader.GetString(4)), reader.GetDecimal(5),
                    reader.GetDecimal(6), reader.GetDecimal(7), reader.GetFieldValue<DateTimeOffset>(8), [],
                    reader.IsDBNull(9) ? null : reader.GetString(9),
                    reader.IsDBNull(10) ? null : reader.GetString(10),
                    reader.GetString(11), reader.GetBoolean(12),
                    reader.IsDBNull(18) ? null : reader.GetDouble(18),
                    reader.IsDBNull(19) ? null : reader.GetDouble(19),
                    reader.IsDBNull(20) ? null : reader.GetDouble(20),
                    reader.IsDBNull(21) ? null : reader.GetDouble(21));
            }
            if (!reader.IsDBNull(13))
                order.Items.Add(new OrderLineResponse(
                    reader.GetGuid(13), reader.GetString(14), reader.GetInt32(15),
                    reader.GetDecimal(16), reader.GetString(17)));
        }
        return order?.ToResponse();
    }
}

public static class OrderPricing
{
    public static PricingResult Calculate(decimal subtotal, DiscountType? discountType, decimal discountValue)
    {
        var discount = discountType switch
        {
            DiscountType.Fixed => Math.Min(discountValue, subtotal),
            DiscountType.Percent => decimal.Round(subtotal * discountValue / 100m, 2, MidpointRounding.AwayFromZero),
            _ => 0m
        };
        return new PricingResult(discount, Math.Max(0m, subtotal - discount));
    }
}

public sealed record PricingResult(decimal Discount, decimal Total);

public sealed record LoginRequest(string Username, string Password);
public sealed record LoginResponse(string Token, string Username, string Role, string RestaurantName, Guid RestaurantId, string? RoleName = null, string[]? Permissions = null, bool IsPreview = false);
public sealed record CurrentAccessResponse(string Role, string RoleName, string[] Permissions);
public sealed record RoleRequest(string? Name, List<string>? Permissions);
public sealed record RoleChangeRequest(Guid? RoleId, string? Role);
public sealed record UserActiveRequest(bool IsActive);
public sealed record ResetPasswordRequest(string NewPassword);
public sealed record RegisterRequest(string RestaurantName, string Username, string Password);
public sealed record ChangePasswordRequest(string CurrentPassword, string NewPassword);
public sealed record CreateUserRequest(string Username, string Password, string? Role = null, Guid? RoleId = null);
public sealed record CategoryRequest(string Name, int SortOrder = 0);
public sealed record MenuItemRequest(Guid CategoryId, string Name, string? Description, decimal Price, string? ImageUrl, bool IsAvailable = true);
public sealed record MenuItemResponse(Guid Id, string Name, string Description, decimal Price, string? ImageUrl, bool IsAvailable);
public sealed record CategoryResponse(Guid Id, string Name, int SortOrder, List<MenuItemResponse> Items);
public sealed record PublicMenuResponse(
    string RestaurantName, string Address, List<CategoryResponse> Categories,
    double? Latitude = null, double? Longitude = null);
public sealed record PublicRestaurantResponse(Guid Id, string Name, string Address);
public sealed record PublicOrderRequest(
    string Name, string Phone, OrderType Type, string? DeliveryAddress, List<CreateOrderLineRequest>? Items,
    double? DeliveryLatitude = null, double? DeliveryLongitude = null);
public sealed record CustomerRegisterRequest(
    string? Name, string? Phone, string? Email, string? Password, string? City = null,
    string? Country = null, string? Department = null);
public sealed record CustomerLoginRequest(string? Email, string? Password);
public sealed record CustomerLoginResponse(
    string Token, Guid AccountId, string Email, string Name, string Phone, string? City = null,
    string? Country = null, string? Department = null);
public sealed record CustomerSearchAreaRequest(string? City, string? Country, string? Department = null);
public sealed record CustomerSearchAreaResponse(string City, string? Department, string Country);
public sealed record CustomerCreateOrderRequest(
    OrderType Type, string? DeliveryAddress, List<CreateOrderLineRequest>? Items,
    double? DeliveryLatitude = null, double? DeliveryLongitude = null);
public sealed record CustomerRestaurantResponse(Guid Id, string Name, bool IsListedInDirectory, string Address);
public sealed record CustomerReservationRequest(string? Name, string? Phone, DateTimeOffset RequestedAt, int PartySize, string? Notes, Guid? TableId = null, string? Email = null, string? TimeZone = null);
public sealed record CustomerReservationStatusRequest(string Status);
public sealed record ReservationTableLockRequest(DateTimeOffset RequestedAt);
public sealed record StaffReservationRequest(string? Name, string? Phone, DateTimeOffset RequestedAt, int PartySize, string? Notes, string? Email = null, string? TimeZone = null);
public sealed record CustomerReservationResponse(
    Guid Id, Guid RestaurantId, Guid? CustomerIdentityId, string Name, string Phone,
    DateTimeOffset RequestedAt, int PartySize, string Notes, string Status, DateTimeOffset CreatedAt,
    Guid? TableId = null, string? TableName = null, string? RestaurantName = null, string Source = "Customer", string? ContactEmail = null);
public sealed record PublicTableResponse(
    Guid Id, string Name, int Seats, int? X, int? Y, string Shape, Guid? RoomId,
    bool IsOccupied, bool IsReservedAtTime = false, bool IsReservationLocked = false);
public sealed record PublicFloorPlanResponse(List<FloorPlanObject> Objects, List<PublicTableResponse> Tables);
public sealed record DirectoryVisibilityRequest(bool IsListed);
public sealed record DirectoryVisibilityResponse(bool IsListed);
public sealed record RestaurantProfileRequest(string? Address, double? Latitude = null, double? Longitude = null);
public sealed record RestaurantProfileResponse(string Name, string Address, double? Latitude = null, double? Longitude = null);
public sealed record CustomerResponse(Guid Id, string Name, string Phone, DateTimeOffset CreatedAt, long OrderCount, DateTimeOffset? LastOrderAt);
public sealed record TableRequest(string Name, int Seats = 2, string Shape = "round", Guid? RoomId = null);
public sealed record MarkFloorShapeAsTableRequest(Guid ObjectId, string? Name, int Seats, Guid? RoomId = null);
public sealed record TablePlacementRequest(Guid Id, int X, int Y, string Shape, Guid? RoomId = null);
public sealed record TableLayoutRequest(List<TablePlacementRequest>? Tables);
public sealed record RestoreTableRequest(Guid? RoomId = null);
public sealed record TableOccupancyRequest(bool IsOccupied);
public sealed record TableResponse(
    Guid Id, string Name, int Seats, bool IsActive, bool IsOccupied, int? X, int? Y,
    string Shape, Guid? RoomId, bool IsVisibleInFloorPlan = true,
    bool IsManuallyOccupied = false, bool HasActiveOrder = false, bool IsReserved = false,
    bool IsReservationLocked = false);
public sealed record ReservationTableLockResponse(Guid TableId, int RemainingSeconds, string? Error = null);
public sealed record FloorPlanObject(Guid Id, string Kind, int X, int Y, int Width, int Height, string? Label, Guid? RoomId = null, Guid? TableId = null, int? Seats = null);
public sealed record FloorPlanDocument(List<FloorPlanObject>? Objects);

/// <summary>Plano con el que nace un restaurante: un único salón, del mismo tamaño que el que crea el editor del frontend.</summary>
public static class FloorPlanDefaults
{
    public const string DefaultRoomLabel = "Salón principal";

    public static FloorPlanDocument NewRestaurant() =>
        new([new FloorPlanObject(Guid.NewGuid(), "room", 28, 30, 1040, 620, DefaultRoomLabel)]);
}
public sealed record CreateOrderRequest(OrderType Type, Guid? TableId, List<CreateOrderLineRequest> Items, DiscountType? DiscountType = null, decimal DiscountValue = 0);
public sealed record CreateOrderLineRequest(Guid MenuItemId, int Quantity, string? Notes);
public sealed record OrderLineResponse(Guid MenuItemId, string Name, int Quantity, decimal UnitPrice, string Notes);
public sealed record OrderResponse(
    Guid Id, long Number, OrderType Type, Guid? TableId, OrderStatus Status,
    decimal Subtotal, decimal Discount, decimal Total, DateTimeOffset CreatedAt,
    List<OrderLineResponse> Items, string? CustomerName = null, string? CustomerPhone = null,
    string FulfillmentDetails = "", bool IsPaid = false,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? RestaurantName = null,
    double? DeliveryLatitude = null, double? DeliveryLongitude = null,
    double? RestaurantLatitude = null, double? RestaurantLongitude = null);
public sealed class MutableOrderResponse(
    Guid id, long number, OrderType type, Guid? tableId, OrderStatus status,
    decimal subtotal, decimal discount, decimal total, DateTimeOffset createdAt,
    List<OrderLineResponse> items, string? customerName = null, string? customerPhone = null,
    string fulfillmentDetails = "", bool isPaid = false,
    double? deliveryLatitude = null, double? deliveryLongitude = null,
    double? restaurantLatitude = null, double? restaurantLongitude = null)
{
    public List<OrderLineResponse> Items { get; } = items;
    public OrderResponse ToResponse() => new(
        id, number, type, tableId, status, subtotal, discount, total, createdAt, Items,
        customerName, customerPhone, fulfillmentDetails, isPaid, null,
        deliveryLatitude, deliveryLongitude, restaurantLatitude, restaurantLongitude);
}
public sealed record UpdateOrderStatusRequest(OrderStatus Status);
public sealed record CheckoutRequest(PaymentMethod Method);
public sealed record DailyReport(DateOnly Date, long Orders, decimal Revenue, decimal Discounts, decimal Cash, decimal Card);
public enum OrderType { DineIn, Takeaway, Delivery, QuickSale }
public enum OrderStatus { Pending, Preparing, Ready, Served, Completed, Cancelled }
public enum DiscountType { Fixed, Percent }
public enum PaymentMethod { Cash, Card }
public enum UserRole { Administrator, Cashier, Kitchen, Manager }
