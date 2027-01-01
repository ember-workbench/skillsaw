from helper import helper


def simple(a):
    return helper(a) + 1


def tangled(a, b, c, d, e, f):
    out = ""
    for i in range(a):
        if b > i:
            if c > i:
                if d > i:
                    if e > i:
                        out += "deep"
                    elif f > i:
                        out += "f"
            elif c == i or d == i:
                out += "eq"
        elif b == i and c != d:
            out += "b"
    if out == "":
        return "none"
    else:
        return out
