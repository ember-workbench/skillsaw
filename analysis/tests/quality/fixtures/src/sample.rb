def simple(a)
  a + 1
end

def tangled(a, b, c, d, e, f)
  out = ''
  a.times do |i|
    if b > i
      if c > i
        if d > i
          if e > i
            out += 'deep'
          elsif f > i
            out += 'f'
          end
        end
      elsif c == i || d == i
        out += 'eq'
      end
    elsif b == i && c != d
      out += 'b'
    end
  end
  if out == ''
    return 'none'
  else
    return out
  end
end
