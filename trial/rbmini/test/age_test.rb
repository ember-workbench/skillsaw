require 'minitest/autorun'
require_relative '../lib/age'
class AgeTest < Minitest::Test
  def test_adult
    assert Age.new.adult?(30)
    refute Age.new.adult?(3)
  end
end
