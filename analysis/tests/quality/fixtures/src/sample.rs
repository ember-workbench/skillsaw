pub fn simple(a: i32) -> i32 {
    a + 1
}

pub fn tangled(a: i32, b: i32, c: i32, d: i32, e: i32, f: i32, g: i32, h: i32) -> String {
    let mut out = String::new();
    for i in 0..a {
        if b > i {
            if c > i {
                if d > i {
                    if e > i {
                        out += "deep";
                    } else if f > i {
                        out += "f";
                    }
                }
            } else if c == i || d == i {
                out += "eq";
            }
        } else if b == i && c != d && g != h {
            out += "b";
        }
    }
    if out.is_empty() {
        return "none".to_string();
    } else {
        return out;
    }
}
