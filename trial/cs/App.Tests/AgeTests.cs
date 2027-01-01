using App;
using Xunit;

public class AgeTests
{
    [Fact]
    public void Adult()
    {
        Assert.True(Age.IsAdult(30));
        Assert.False(Age.IsAdult(3));
    }
}
