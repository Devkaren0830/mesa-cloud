using Xunit;

public class CoreRulesTests
{
    [Fact]
    public void PasswordHash_VerifiesOnlyTheOriginalPassword()
    {
        var hash = PasswordHash.Create("a-long-unique-password");

        Assert.True(PasswordHash.Verify("a-long-unique-password", hash));
        Assert.False(PasswordHash.Verify("a-different-password", hash));
    }

    [Theory]
    [InlineData("not-a-hash")]
    [InlineData("99999999.c2FsdA==.aGFzaA==")]
    [InlineData("210000.%%% .%%%")]
    public void PasswordHash_RejectsMalformedHashes(string hash)
    {
        Assert.False(PasswordHash.Verify("any-password", hash));
    }

    [Fact]
    public void OrderPricing_CapsFixedDiscountAtSubtotal()
    {
        var result = OrderPricing.Calculate(24.50m, DiscountType.Fixed, 50m);

        Assert.Equal(24.50m, result.Discount);
        Assert.Equal(0m, result.Total);
    }

    [Fact]
    public void OrderPricing_RoundsPercentageDiscountToCents()
    {
        var result = OrderPricing.Calculate(100.05m, DiscountType.Percent, 12.5m);

        Assert.Equal(12.51m, result.Discount);
        Assert.Equal(87.54m, result.Total);
    }

    [Fact]
    public void OrderPricing_LeavesTotalUnchangedWithoutDiscount()
    {
        var result = OrderPricing.Calculate(8.75m, null, 0m);

        Assert.Equal(0m, result.Discount);
        Assert.Equal(8.75m, result.Total);
    }

    [Theory]
    [InlineData("cafe.admin", true)]
    [InlineData("cashier_1", true)]
    [InlineData("a", false)]
    [InlineData("bad name", false)]
    [InlineData("not-valid!", false)]
    public void AccountIdentity_ValidatesLoginNames(string username, bool expected)
    {
        Assert.Equal(expected, AccountIdentity.IsValidUsername(username));
    }

    [Fact]
    public void AccountIdentity_TrimsUsernamesWithoutChangingCase()
    {
        Assert.Equal("CafeAdmin", AccountIdentity.NormalizeUsername(" CafeAdmin "));
    }

    [Theory]
    [InlineData("+57 (300) 123-4567", true)]
    [InlineData("1234567", true)]
    [InlineData("123", false)]
    [InlineData("abc1234567", false)]
    [InlineData("++573001234567", false)]
    public void CustomerContactRules_ValidatePhoneNumbers(string phone, bool expected)
    {
        Assert.Equal(expected, CustomerContactRules.IsValidPhone(phone));
    }

    [Fact]
    public void CustomerContactRules_NormalizePhoneNumbers()
    {
        Assert.Equal("+573001234567", CustomerContactRules.NormalizePhone("+57 (300) 123-4567"));
    }

    [Theory]
    [InlineData("cliente@example.com", true)]
    [InlineData(" Cliente+pedidos@Example.com ", true)]
    [InlineData("not-an-email", false)]
    [InlineData("cliente @example.com", false)]
    [InlineData("", false)]
    public void CustomerAccountRules_ValidateEmailAddresses(string email, bool expected)
    {
        Assert.Equal(expected, CustomerAccountRules.IsValidEmail(CustomerAccountRules.NormalizeEmail(email)));
    }

    [Fact]
    public void CustomerAccountRules_NormalizeEmailAddresses()
    {
        Assert.Equal("cliente@example.com", CustomerAccountRules.NormalizeEmail(" Cliente@Example.com "));
    }

    [Theory]
    [InlineData("", false)]
    [InlineData("short-pass", false)]
    [InlineData("123456789012", true)]
    public void CustomerAccountRules_ValidatePasswordLength(string password, bool expected)
    {
        Assert.Equal(expected, CustomerAccountRules.IsValidPassword(password));
    }

    [Fact]
    public void CustomerAccountRules_RejectsPasswordsOverTheMaximumLength()
    {
        Assert.False(CustomerAccountRules.IsValidPassword(new string('a', 257)));
    }

    [Fact]
    public void FloorPlanPlacementRules_UsesFirstOpenPosition()
    {
        Assert.Equal((42, 42), FloorPlanPlacementRules.FindAvailablePosition([]));
        Assert.Equal((247, 42), FloorPlanPlacementRules.FindAvailablePosition([(42, 42)]));
    }

    [Fact]
    public void FloorPlanPlacementRules_ReportsWhenThePlanIsFull()
    {
        var occupied = Enumerable.Range(0, 200)
            .Select(index => (X: 42 + index % 5 * 205, Y: 42 + index / 5 * 160));

        Assert.Null(FloorPlanPlacementRules.FindAvailablePosition(occupied));
    }

    [Theory]
    [InlineData("Juana", "3168396462", 2, 60, null)]
    [InlineData("Juana", "+57 316 839 6462", 20, 0, null)]
    [InlineData("", "3168396462", 2, 60, "Indica el nombre de quien reserva.")]
    [InlineData("Juana", "123", 2, 60, "Indica un teléfono válido.")]
    [InlineData("Juana", "3168396462", 0, 60, "Indica entre 1 y 20 personas.")]
    [InlineData("Juana", "3168396462", 21, 60, "Indica entre 1 y 20 personas.")]
    [InlineData("Juana", "3168396462", 2, -30, "Elige una fecha desde ahora hasta 6 meses.")]
    [InlineData("Juana", "3168396462", 2, 60 * 24 * 181, "Elige una fecha desde ahora hasta 6 meses.")]
    public void StaffReservationRules_ValidatesReservationData(string name, string phone, int partySize, int minutesFromNow, string? expected)
    {
        var now = new DateTimeOffset(2026, 11, 18, 12, 0, 0, TimeSpan.Zero);

        Assert.Equal(expected, StaffReservationRules.Validate(name, phone, partySize, now.AddMinutes(minutesFromNow), "", now));
    }

    [Fact]
    public void StaffReservationRules_RejectsLongNotes()
    {
        var now = DateTimeOffset.UtcNow;

        Assert.NotNull(StaffReservationRules.Validate("Juana", "3168396462", 2, now.AddHours(1), new string('x', 501), now));
    }
}

public class PermissionRulesTests
{
    [Fact]
    public void Normalize_RejectsUnknownPermissions()
    {
        Assert.Null(Permissions.Normalize(["pos", "volar"]));
    }

    [Fact]
    public void Normalize_AddsImpliedPermissionsAndRemovesDuplicates()
    {
        Assert.Equal(["kitchen.view", "kitchen.update"], Permissions.Normalize(["kitchen.update", "kitchen.update"]));
        Assert.Equal(["reservations.table", "reservations.manage"], Permissions.Normalize(["reservations.manage"]));
    }

    [Fact]
    public void Normalize_AcceptsEmptyAndNull()
    {
        Assert.Empty(Permissions.Normalize([])!);
        Assert.Empty(Permissions.Normalize(null)!);
    }

    [Fact]
    public void Defaults_AreValidAndAdministratorHasEverything()
    {
        foreach (var role in new[] { "Manager", "Cashier", "Kitchen" })
            Assert.Equal(Permissions.DefaultsFor(role).OrderBy(x => x), Permissions.Normalize(Permissions.DefaultsFor(role))!.OrderBy(x => x));
        Assert.Equal(Permissions.All, Permissions.DefaultsFor("Administrator"));
        Assert.Empty(Permissions.DefaultsFor("Staff"));
    }
}
