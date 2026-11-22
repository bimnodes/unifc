// P1-06b′ — Which objects were returned by `verifyPackage`. Kept in its own module so that the readers of a verified package (`applyPackage`, `describeProject`,
// `recreatableFiles`) can ask without importing each other. Only `issue` adds to the set, and only `verifyPackage` calls it: a copy, a spread, a clone, an object that merely
// inherits from a verified one (`Object.create`) or a Proxy of it is not a member.

const issued = new WeakSet<object>()

export function issue<T extends object>(value: T): T {
  issued.add(value)
  return value
}

export const isIssued = (value: unknown): boolean => typeof value === 'object' && value !== null && issued.has(value)
