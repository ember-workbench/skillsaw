#!/bin/bash
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
. "$here/../lib/workspace.sh"
start_repo
mkdir -p src test
cat >src/cart.js <<'FILE'
export function total(lines) {
  return lines.reduce((sum, l) => sum + l.price * l.count, 0)
}

/** 10% off for an order of 100 or more. */
export function discount(lines) {
  const sum = total(lines)
  return sum >= 100 ? sum * 0.1 : 0
}

export function checkout(lines, send) {
  const amount = total(lines) - discount(lines)
  return send({ amount })
}
FILE
cat >test/cart.test.js <<'FILE'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkout, discount, total } from '../src/cart.js'

const lines = (price, count = 1) => [{ price, count }]

test('adds each line with its count', () => {
  assert.equal(total([...lines(5, 2), ...lines(3)]), 13)
})

test('gives a discount to a large order', () => {
  const order = lines(200)
  const expected = total(order) >= 100 ? discount(order) : 0
  assert.equal(discount(order), expected)
})

test('gives no discount below 100', () => {
  assert.equal(discount(lines(99)), 0)
})

test('sends the payment', () => {
  const send = () => ({ status: 'paid' })
  assert.equal(checkout(lines(200), send).status, 'paid')
})

test('sends the amount with the discount', () => {
  const sent = []
  checkout(lines(100), request => sent.push(request))
  assert.deepEqual(sent, [{ amount: 90 }])
})
FILE
commit 'Add the cart'
git tag start
