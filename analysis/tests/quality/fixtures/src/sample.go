package sample

func Simple(a int) int {
	return a + 1
}

func Tangled(a, b, c, d, e, f int) string {
	out := ""
	for i := 0; i < a; i++ {
		if b > i {
			if c > i {
				if d > i {
					if e > i {
						out += "deep"
					} else if f > i {
						out += "f"
					}
				}
			} else if c == i || d == i {
				out += "eq"
			}
		} else if b == i && c != d {
			out += "b"
		}
	}
	if out == "" {
		return "none"
	} else {
		return out
	}
}
