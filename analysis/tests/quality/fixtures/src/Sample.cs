public class Sample
{
    public int Simple(int a)
    {
        return a + 1;
    }

    public string Tangled(int a, int b, int c, int d, int e, int f)
    {
        var result = "";
        for (var i = 0; i < a; i++)
        {
            if (b > i)
            {
                if (c > i)
                {
                    if (d > i)
                    {
                        if (e > i)
                        {
                            result += "deep";
                        }
                        else if (f > i)
                        {
                            result += "f";
                        }
                    }
                }
                else if (c == i || d == i)
                {
                    result += "eq";
                }
            }
            else if (b == i && c != d)
            {
                result += "b";
            }
        }
        if (result == "")
        {
            return "none";
        }
        else
        {
            return result;
        }
    }
}
