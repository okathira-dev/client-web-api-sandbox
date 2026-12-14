import { createCarryBound } from "./carryBound";
import { initialSimState, profileOfDaily } from "./simulate";
import type { RollingTopping } from "./types";

const fill: RollingTopping = {
  id: "single",
  name: "補充",
  capacityGb: 1,
  period: { kind: "days", days: 1 },
  price: 101,
  origin: "custom",
};
const groups = [
  { from: 0, choices: [[]] },
  { from: 1, choices: [[]] },
];
const profile = profileOfDaily([1, 1]);

test("年末まで賄える1本で補充が起きない枝だけを除く", () => {
  const check = createCarryBound(groups, profile, 1000, [fill.price])(
    { scheduled: [], fill },
    1000,
  );
  const state = initialSimState();
  const lot = {
    expiry: 2,
    remaining: 3,
    unlimited: false,
    price: 200,
    capacityGb: 3,
    validity: 2,
  };
  state.lots.push(lot);
  expect(check(0, state, 1000, 0)).toBe(false);
  lot.expiry = 1;
  expect(check(0, state, 1000, 0)).not.toBe(false);
  lot.expiry = 2;
  state.result.fillBuys = 1;
  expect(check(0, state, 1000, 0)).not.toBe(false);
});

test.each([1, 9, 11, 101, 10000000])(
  "補充が%s円でも、ちょうど2本買える予算を除かない",
  (price) => {
    const check = createCarryBound(groups, profile, 2 * price, [price])(
      { scheduled: [], fill: { ...fill, price } },
      2 * price,
    );
    for (const visited of [0, 100, 3000, 9000]) {
      const testCandidate = check(0, initialSimState(), 2 * price, visited);
      expect(
        testCandidate === false ? false : testCandidate(0, 2 * price),
      ).toBe(true);
    }
  },
);
