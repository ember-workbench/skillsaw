import { describe, expect, it } from 'vitest'
import { rustGraph } from '../../src/quality/imports-rust'
import { rustPaths, useTree } from '../../src/quality/rust-paths'
import { treeOf } from './helpers'

const graph = (files: Record<string, string>) => rustGraph(treeOf(files)).deps
const CARGO =
  '[package]\nname = "my-vault"\nversion = "0.1.0"\n\n[lib]\ncrate-type = ["cdylib", "lib"]\n'

describe('useTree', () => {
  it('gives each path of a tree', () => {
    expect(useTree('crate::{a::B, c::{self, D as E}, f::*}')).toEqual([
      ['crate', 'a', 'B'],
      ['crate', 'c', 'self'],
      ['crate', 'c', 'D'],
      ['crate', 'f', '*'],
    ])
  })
})

describe('rustPaths', () => {
  const paths = (source: string) =>
    rustPaths(source).map(p => [...p.inside, '>', ...p.segments].join(' '))

  it('gives the paths of the code, with the inline modules', () => {
    expect(
      paths(
        'use crate::a::A;\npub mod x {\n  use super::b::B;\n  fn f() { crate::c::go(); }\n}\nuse std::fmt;\n',
      ),
    ).toEqual(['> crate a A', 'x > super b B', 'x > crate c go', '> std fmt'])
  })

  it('does not read a comment, a string or a test module', () => {
    expect(
      paths(
        "// use crate::a::A;\nconst S: &str = \"use crate::b::B; {\";\nconst R: &str = r#\"crate::c::C {\"#;\nfn f<'a>(x: &'a str, c: char) -> bool { c == '{' || c == '\\'' }\n#[cfg(test)]\nmod tests {\n  use super::d::D;\n  fn t() { if true { crate::e::go() } }\n}\nuse crate::z::Z;\n",
      ),
    ).toEqual(['> crate z Z'])
  })
})

describe('rustGraph', () => {
  it('has one node for each file of an Anchor program', () => {
    expect(
      graph({
        'Cargo.toml': '[workspace]\nmembers = ["programs/*"]\n',
        'programs/vault/Cargo.toml': CARGO,
        'programs/vault/src/lib.rs':
          'pub mod error;\npub mod instructions;\npub mod state;\nuse anchor_lang::prelude::*;\nuse instructions::*;\n',
        'programs/vault/src/error.rs': '',
        'programs/vault/src/instructions/mod.rs': 'pub mod deposit;\npub use deposit::*;\n',
        'programs/vault/src/instructions/deposit.rs':
          'use crate::{error::VaultError, state::Vault};\nuse super::helpers;\n',
        'programs/vault/src/state.rs': 'use anchor_lang::prelude::*;\n',
        'programs/vault/tests/deposit.rs': 'use my_vault::state::Vault;\n',
        'target/debug/build/x.rs': '',
      }),
    ).toEqual({
      'programs/vault/src/lib.rs': ['programs/vault/src/instructions/mod.rs'],
      'programs/vault/src/error.rs': [],
      'programs/vault/src/instructions/mod.rs': ['programs/vault/src/instructions/deposit.rs'],
      'programs/vault/src/instructions/deposit.rs': [
        'programs/vault/src/error.rs',
        'programs/vault/src/state.rs',
        'programs/vault/src/instructions/mod.rs',
      ],
      'programs/vault/src/state.rs': [],
    })
  })

  it('finds a crate of the repo by its name, and a program of the crate', () => {
    expect(
      graph({
        'vault/Cargo.toml': CARGO,
        'vault/src/lib.rs': '',
        'vault/src/state.rs': '',
        'vault/src/main.rs': 'use my_vault::state::Vault;\n',
        'vault/src/bin/tool.rs': 'use my_vault::run;\nuse crate::own;\n',
        'cli/Cargo.toml': "[package]\nname = 'cli'\n",
        'cli/src/main.rs': 'mod args;\nuse args::Args;\nuse my_vault::state::Vault;\n',
        'cli/src/args.rs': 'use crate::Config;\n',
      }),
    ).toEqual({
      'vault/src/lib.rs': [],
      'vault/src/state.rs': [],
      'vault/src/main.rs': ['vault/src/state.rs'],
      'vault/src/bin/tool.rs': ['vault/src/lib.rs'],
      'cli/src/main.rs': ['cli/src/args.rs', 'vault/src/state.rs'],
      'cli/src/args.rs': ['cli/src/main.rs'],
    })
  })

  it('gives no edge for a crate name that two crates have', () => {
    const files = { 'Cargo.toml': '[package]\nname = "demo"\n', 'src/lib.rs': '' }
    const twice = Object.fromEntries(
      ['a', 'b'].flatMap(d => Object.entries(files).map(([f, t]) => [`${d}/${f}`, t])),
    )
    const deps = graph({
      ...twice,
      'c/Cargo.toml': '[package]\nname = "c"\n',
      'c/src/lib.rs': 'use demo::X;\n',
    })
    expect(deps['c/src/lib.rs']).toEqual([])
  })
})
