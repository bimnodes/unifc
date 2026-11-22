// P1-05b′ — the identity of a property set the app owns survives its rewrite.

const GUID = /^[0-9A-Za-z_$]{22}$/

// The writers below remove the old set and its relation and write new ones; the GlobalId of each is what other
// files and tools may point at, so the new ones take the old ones' (the set's first, then the relation's, in the order the writers ask for them). Anything missing or
// not shaped like a GlobalId gets a fresh one from `fresh`. `statement` is the old set's text, `id` its number.
export function guidsOfOldSet(source: string, statement: string, id: string): (string | undefined)[] {
  const first = (text: string) => /^\s*(?:#\d+\s*=\s*)?IFC[A-Z0-9]+\s*\(\s*'([^']*)'/i.exec(text)?.[1]
  const relation = new RegExp(String.raw`(?<![^;\s])#\d+\s*=\s*IFCRELDEFINESBYPROPERTIES\s*\(\s*'([^']*)'[^;]*,#${id}\)\s*;`, 'i').exec(source)
  return [first(statement), relation?.[1]]
}

export function reuseGuids(old: (string | undefined)[], fresh: () => string): () => string {
  let next = 0
  return () => {
    const kept = old[next++]
    return kept !== undefined && GUID.test(kept) ? kept : fresh()
  }
}
