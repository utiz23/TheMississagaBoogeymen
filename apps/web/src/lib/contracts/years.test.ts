import test from 'node:test'
import assert from 'node:assert/strict'
import { contractState, titlesPassed, yearsLeft } from './years.ts'

// Titles by release order: NHL 26 = 26 ... NHL 29 = 29 (a title not yet released is simply absent).
const ORDERS_27 = [25, 26, 27]
const ORDERS_28 = [25, 26, 27, 28]
const ORDERS_29 = [25, 26, 27, 28, 29]
const signedIn27For2 = { lengthYears: 2, signedTitleOrder: 27 }

void test('signed in NHL 27 for 2 years: 2 left in NHL 27, 1 in NHL 28, free agent in NHL 29', () => {
  assert.equal(yearsLeft(signedIn27For2, ORDERS_27, 27), 2)
  assert.equal(contractState(2), 'active')
  assert.equal(yearsLeft(signedIn27For2, ORDERS_28, 28), 1)
  assert.equal(contractState(1), 'contract-year')
  assert.equal(yearsLeft(signedIn27For2, ORDERS_29, 29), 0)
  assert.equal(contractState(0), 'free-agent')
})

void test('years left never go below 0 and never read the id order', () => {
  assert.equal(yearsLeft(signedIn27For2, [27, 28, 29, 30, 31], 31), 0)
  // The same orders in any list order give the same answer.
  assert.equal(yearsLeft(signedIn27For2, [28, 25, 27, 26], 28), 1)
})

void test('a gap in release order still counts titles, not the difference', () => {
  // NHL 28 was never released: orders 27 then 29. Signed in 27 for 2: at 29 one title passed.
  assert.equal(titlesPassed(27, [26, 27, 29], 29), 1)
  assert.equal(yearsLeft(signedIn27For2, [26, 27, 29], 29), 1)
})

void test('a title released after "now" does not run the deal down', () => {
  assert.equal(yearsLeft(signedIn27For2, ORDERS_29, 27), 2)
})

void test('a deal with no known signing order counts no title passed', () => {
  assert.equal(yearsLeft({ lengthYears: 3, signedTitleOrder: null }, ORDERS_29, 29), 3)
})
