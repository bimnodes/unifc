---
type: constitution
title: unifc — Constitution
description: Normas no negociables de UniFC - Aplicación BIM multiidioma
tags: [sdd, constitution]
timestamp: 2026-11-02T19:47:42Z
topic: sdd
status: ratified
version: v1.0.0
ratified_date: 2026-11-02
---

# unifc — Constitution v1.0.0

**Proyecto:** UniFC — Plataforma BIM de código abierto  
**Ratificado:** 2 de noviembre de 2026  
**Público:** No-técnico (explicaciones en términos simples)

---

## 1. Stack canon

- **Lenguaje base:** JavaScript (Node.js 18+)
- **Framework UI:** React 19+
- **Empaquetador:** Vite
- **Entorno:** Navegador web (escritorio)

**No negociable:** Todas las dependencias se pinen en `package.json`. Actualizaciones requieren revisión de seguridad.

## 2. Quality bar

- **Formato:** El código se formatea automáticamente en cada commit (guardrail automático).
- **Tipado:** TypeScript con `tsconfig.json` estricto — el navegador rechaza código sin tipos.
- **Pruebas:** Cada feature nueva tiene al menos una prueba que confirma que funciona.
- **Errores:** Los errores se capturan y muestran al usuario en lugar de romper la app.

## 3. Conventions

### 3.1 Internacionalización (i18n) — **Norma principal**

**El programa DEBE estar disponible SIEMPRE en tres idiomas: alemán, inglés y español.**

Esto significa:
- Ningún texto visible puede estar escrito directamente en el código.
- Todos los textos viven en archivos de traducción JSON (en `src/locales/`).
- La pantalla de inicio siempre tiene un selector de idioma (banderas o menu).
- El idioma elegido se guarda automáticamente en la memoria del navegador (localStorage).
- **Cualquier texto nuevo se agrega primero al archivo de traducción, luego se usa en el código.**
- Un revisor puede cambiar cualquier texto en 5 minutos sin tocar código.

**Idiomas soportados:**
- 🇩🇪 `de` — Deutsch (Alemán)
- 🇬🇧 `en` — English (Inglés)
- 🇪🇸 `es` — Español

### 3.2 Estructura de archivos

```
src/
  locales/
    de.json      (textos en alemán)
    en.json      (textos en inglés)
    es.json      (textos en español)
  components/
    (componentes React)
```

### 3.3 Nombrado

- Componentes React: PascalCase (`HomeScreen.tsx`)
- Funciones/variables: camelCase (`handleClick`)
- Archivos CSS: kebab-case (`home-screen.css`)

## 4. Branching & shipping

- **Ramas:** Cada cambio va en una rama nueva (`feature/descripcion`).
- **PRs obligatorios:** Antes de merge, otro humano revisa.
- **Main protegida:** No se puede hacer push directo a `main` — siempre PR.
- **Commits:** Mensaje claro en español o inglés (máximo 72 caracteres).

## 5. Security & privacy floor

- **Secretos:** Nunca en el código. Si necesitas API keys, van en archivos `.env.local` (gitignored).
- **Datos del usuario:** Se guardan localmente en el navegador (localStorage), nunca se envían sin permiso.
- **Dependencias:** Revisar regularmente por vulnerabilidades (`npm audit`).

## 6. UX / accessibility floor (if there is a UI)

- **Responsive:** La UI funciona en escritorio (1440px), tablet (768px) y móvil (390px).
- **Contraste:** Textos legibles en luz y oscuridad (light/dark mode).
- **Teclado:** Se puede navegar sin ratón (Tab, Enter, etc.).
- **Velocidad:** La pantalla principal carga en < 2 segundos.

## 7. Performance budgets

- **JavaScript bundle:** < 500 KB (comprimido).
- **Cargas de proyecto:** < 3 segundos para archivos IFC pequeños.
- **Respuesta a clicks:** < 100ms (usuario ve feedback inmediato).

## 8. Knowledge & decisions

Todas las decisiones se registran aquí:
- **¿Por qué tres idiomas?** Usuarios alemanes, españoles e internacionales. i18n desde el inicio, no como parche.
- **¿Por qué localStorage?** Datos locales = privacidad. Ningún servidor necesario en v1.
- **¿Por qué React?** Rápido, componentes reutilizables, ecosistema maduro.

---

## Definition of Done (el checklist para merge)

Cada PR debe pasar TODAS estas verificaciones:

- [ ] **Código:** TypeScript compila sin errores (0 warnings).
- [ ] **Pruebas:** Nueva feature tiene prueba(s); todas pasan.
- [ ] **i18n:** Cada texto nuevo está en `de.json`, `en.json`, `es.json`. ✅ Sin excepciones.
- [ ] **UI:** Se ve bien en 1440px, 768px y 390px (revisor abre las tres en el navegador).
- [ ] **Accesibilidad:** Se puede navegar con teclado.
- [ ] **Performance:** Carga rápido (< 2s en red normal).
- [ ] **Documentación:** Archivo README o comentario en el PR explica QUÉ y POR QUÉ (no CÓMO).
- [ ] **Commit message:** Claro, bajo 72 caracteres, en presente ("Add feature", no "Added").

---

## Amendment log (append-only)

| Date | Version | Change | Why |
|------|---------|--------|-----|
| 2026-11-02 | v1.0.0 | **Ratificada.** Stack React/Vite, i18n obligatorio en tres idiomas (de/en/es), Definition of Done con checklist. | Normas claras desde el inicio. i18n no es "para después" — es ahora. |
| 2026-11-02 | v1.0.0 | **Implementada:** HomeScreen con i18n funcional (de/en/es). Textos en archivos JSON. Idioma alemán por defecto. Rama: feature/home-screen-i18n. | Primera pantalla siguiendo constitución. |
