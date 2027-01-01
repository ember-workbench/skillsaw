public class Sample {
    public int simple(int a) {
        return a + 1;
    }

    public String tangled(int a, int b, int c, int d, int e, int f) {
        String out = "";
        for (int i = 0; i < a; i++) {
            if (b > i) {
                if (c > i) {
                    if (d > i) {
                        if (e > i) {
                            out += "deep";
                        } else if (f > i) {
                            out += "f";
                        }
                    }
                } else if (c == i || d == i) {
                    out += "eq";
                }
            } else if (b == i && c != d) {
                out += "b";
            }
        }
        if (out.isEmpty()) {
            return "none";
        } else {
            return out;
        }
    }
}
