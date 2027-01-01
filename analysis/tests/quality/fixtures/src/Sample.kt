fun simple(a: Int): Int {
    return a + 1
}

fun tangled(a: Int, b: Int, c: Int, d: Int, e: Int, f: Int): String {
    var out = ""
    for (i in 0 until a) {
        if (b > i) {
            if (c > i) {
                if (d > i) {
                    if (e > i) {
                        out += "deep"
                    } else if (f > i) {
                        out += "f"
                    }
                }
            } else if (c == i || d == i) {
                out += "eq"
            }
        } else if (b == i && c != d) {
            out += "b"
        }
    }
    if (out == "") {
        return "none"
    } else {
        return out
    }
}
