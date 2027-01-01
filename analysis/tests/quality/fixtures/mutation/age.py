def is_adult(age):
    return age >= 18


def double(n):
    return n * 2


class Cart:
    def total(self, items):
        return sum(i * 2 for i in items if i > 0)
