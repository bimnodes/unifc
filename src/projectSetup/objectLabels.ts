import { KNOWN_CATEGORIES } from './ifcObjects'

// 'IFCBUILDINGELEMENTPROXY' -> 'Buildingelementproxy' for classes without a translation
const plainName = (className: string) => className.slice(3).charAt(0) + className.slice(4).toLowerCase()

export const categoryLabel = (className: string, t: (key: string) => string) =>
  KNOWN_CATEGORIES.has(className) ? t(`objects.cat.${className}`) : plainName(className)
