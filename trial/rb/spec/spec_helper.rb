require 'simplecov'
SimpleCov.coverage_dir(ENV.fetch('HENITAI_COVERAGE_DIR', 'coverage'))
SimpleCov.start
require_relative '../lib/age'
