require_relative '../lib/age'
RSpec.describe Age do
  it 'knows an adult' do
    expect(Age.new.adult?(30)).to be(true)
    expect(Age.new.adult?(3)).to be(false)
  end
end
