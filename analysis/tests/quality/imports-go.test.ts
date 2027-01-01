import { describe, expect, it } from 'vitest'
import { goGraph } from '../../src/quality/imports-go'
import { treeOf } from './helpers'

const graph = (files: Record<string, string>) => goGraph(treeOf(files)).deps

describe('goGraph', () => {
  it('has one node for each package folder, and the imports of the project only', () => {
    expect(
      graph({
        'go.mod': 'module example.com/app // the app\n\ngo 1.24\n',
        'main.go':
          'package main\n\nimport "example.com/app/pkg/api"\n\nfunc main() { api.Run() }\n',
        'pkg/api/api.go':
          'package api\n\nimport (\n\t"fmt"\n\t_ "example.com/app/pkg/log"\n\tst "example.com/app/pkg/store" // the data\n\t"example.com/apple/x"\n)\n',
        'pkg/store/store.go': 'package store\n',
        'pkg/log/log.go': 'package log\n',
      }),
    ).toEqual({
      '.': ['pkg/api'],
      'pkg/api': ['pkg/log', 'pkg/store'],
      'pkg/store': [],
      'pkg/log': [],
    })
  })

  it('finds each module of the repo, and the imports between two modules', () => {
    expect(
      graph({
        'go.work': 'go 1.24\nuse (\n\t./svc\n\t./lib\n)\n',
        'svc/go.mod': 'module example.com/svc\n',
        'svc/store/s.go': 'package store\nimport "example.com/lib/log"\n',
        'lib/go.mod': 'module example.com/lib\n',
        'lib/log/l.go': 'package log\n',
        'lib/log/deep/go.mod': 'module example.com/lib/log/deep\n',
        'lib/log/deep/d.go': 'package deep\nimport "example.com/lib/log"\n',
      }),
    ).toEqual({
      'svc/store': ['lib/log'],
      'lib/log': [],
      'lib/log/deep': ['lib/log'],
    })
  })

  it('uses the module of the package when two modules have one name', () => {
    const module = {
      'go.mod': 'module demo\n',
      'a/a.go': 'package a\nimport "demo/b"\n',
      'b/b.go': 'package b\n',
    }
    const files = Object.fromEntries(
      ['one', 'two'].flatMap(d => Object.entries(module).map(([f, t]) => [`${d}/${f}`, t])),
    )
    expect(graph(files)).toMatchObject({ 'one/a': ['one/b'], 'two/a': ['two/b'] })
  })

  it('reads a file with a build tag and a file that does not compile, but not a test', () => {
    expect(
      graph({
        'go.mod': 'module m\n',
        'a/a.go': 'package a\n',
        'a/a_linux.go': '//go:build linux\n\npackage a\n\nimport "m/b"\n',
        'a/a_test.go': 'package a\n\nimport "m/c"\n',
        'a/gen.go': '//go:build ignore\n\npackage main\n\nimport "m/c"\n',
        'b/b.go': 'package b\n\nimport "m/c"\n\nfunc {\n',
        'c/c.go': 'package c\n',
        'testdata/x/x.go': 'package x\n',
        'vendor/v/v.go': 'package v\n',
        '_old/o.go': 'package old\n',
      }),
    ).toEqual({ a: ['b'], b: ['c'], c: [] })
  })

  it('does not read an import in a comment, or a text after the imports', () => {
    expect(
      graph({
        'go.mod': 'module m\n',
        'a/a.go':
          '/*\nPackage a has this:\n\n\timport "m/b"\n*/\npackage a\n\n// import "m/b"\n\nconst s = `\nimport "m/b"\n`\n',
        'b/b.go': 'package b\n',
      }),
    ).toEqual({ a: [], b: [] })
  })

  it('has no node for a file with no go.mod above it', () => {
    expect(graph({ 'a/a.go': 'package a\n' })).toEqual({})
  })

  it('does not read a git submodule: the tree of the base does not have its files', () => {
    expect(
      graph({
        'go.mod': 'module m\n',
        'a/a.go': 'package a\nimport "m/sub/b"\n',
        'sub/.git': 'gitdir: ../.git/modules/sub\n',
        'sub/b/b.go': 'package b\n',
      }),
    ).toEqual({ a: [] })
  })
})
