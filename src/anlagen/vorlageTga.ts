// P2.0 prototype: the Vorlage «HLS» for the Vorlage view: Kategorie > Untergruppe > IFC-Typ > Objekt (no Anlage / IfcDistributionSystem level, no DIN 276 numbers).
// The Kategorie is the kind of Anlage (Abwasseranlagen, Wasseranlagen ...), the Untergruppe a part of it (Grundleitungen, Zentraltechnik ...), as the HLSK catalogue
// (src/newProject/catalog/hlsk.ts) names them; the Objekte are IFC TYPES (IfcPumpType ...): no Exemplare. Only what is an object is here: the service lines of the catalogue
// that are work and not objects (Gerüst, Demontage, Entsorgung, Füllen und Prüfen, Aussparungen und Durchbrüche) have no Objekt and are left out.
// An Untergruppe lists its Objekte flat; group() puts each one under the IFC-Typ node of its class (IfcPumpType ...), and an Objekt takes the PredefinedType of its name from PREDEFINED.
// Every IFC type the form offers (IFC_CLASSES) is used at least once (vorlageIfc.test.ts checks it).
import type { IfcClass, TemplateNode } from './model.ts'

// The IFC PredefinedType an Objekt has by its name (only where the name says it; the rest stays NOTDEFINED)
const PREDEFINED: Record<string, string> = {
  // pumps
  Nassläuferpumpe: 'CIRCULATOR', 'Inline-Pumpe': 'VERTICALINLINE', Normpumpe: 'ENDSUCTION', Doppelpumpe: 'VERTICALINLINE', Zirkulationspumpe: 'CIRCULATOR', Tauchpumpe: 'SUBMERSIBLEPUMP', Abwasserhebeanlage: 'SUMPPUMP', Regenwasserhebeanlage: 'SUMPPUMP',
  // valves
  Absperrarmatur: 'ISOLATING', Absperreinrichtung: 'ISOLATING', Hausanschlussarmatur: 'ISOLATING', Kugelhahn: 'ISOLATING', Absperrklappe: 'ISOLATING', Rückschlagventil: 'CHECK', Rückstauverschluss: 'CHECK', Strangregulierventil: 'DOUBLEREGULATING',
  Regelarmatur: 'REGULATING', Thermostatventil: 'REGULATING', Sicherheitsventil: 'PRESSURERELIEF', Druckminderer: 'PRESSUREREDUCING', Gasdruckregler: 'PRESSUREREDUCING', Schmutzfänger: 'STRAINER', Entnahmearmatur: 'DRAWOFFCOCK',
  // tanks
  Pufferspeicher: 'STORAGE', 'Kaltwasser-Pufferspeicher': 'STORAGE', Trinkwassererwärmer: 'STORAGE', Trinkwasserspeicher: 'STORAGE', Hygienespeicher: 'STORAGE', Löschwasserbehälter: 'STORAGE', Ausdehnungsgefäß: 'EXPANSION', Druckbehälter: 'PRESSUREVESSEL', Druckluftspeicher: 'PRESSUREVESSEL', Regenwasserrückhaltung: 'BASIN',
  // meters, boilers, heaters
  Wasserzähler: 'WATERMETER', Gaszähler: 'GASMETER', Wärmemengenzähler: 'ENERGYMETER', Kältemengenzähler: 'ENERGYMETER', Heizkessel: 'WATER', Pelletkessel: 'WATER', Flachheizkörper: 'RADIATOR', Röhrenheizkörper: 'RADIATOR', Konvektor: 'CONVECTOR',
  // air
  Lüftungsgitter: 'GRILLE', Tellerventil: 'DIFFUSER', Drallauslass: 'DIFFUSER', Wetterschutzgitter: 'LOUVRE', Brandschutzklappe: 'FIREDAMPER', Rauchschutzklappe: 'SMOKEDAMPER', Volumenstromregler: 'CONTROLDAMPER', Wasserfilter: 'WATERFILTER', Luftfilter: 'AIRPARTICLEFILTER',
  // sanitary and waste
  Fettabscheider: 'GREASE', Leichtflüssigkeitsabscheider: 'OIL', Waschtisch: 'WASHHANDBASIN', WC: 'TOILETPAN', Urinal: 'URINAL', Dusche: 'SHOWER', Badewanne: 'BATH', Ausgussbecken: 'SINK', Spülbecken: 'SINK', Bidet: 'BIDET', Spülkasten: 'CISTERN',
  Bodenablauf: 'FLOORTRAP', Hofablauf: 'GULLYSUMP', Dachablauf: 'ROOFDRAIN',
}

const object = (name: string, ifcClass: IfcClass = 'IfcDistributionElementType', predefined: string | undefined = PREDEFINED[name]): TemplateNode => ({ kind: 'family', name, ifcClass, ...(predefined ? { predefined } : {}) })
// An Untergruppe: its Objekte, each put under the IFC-Typ node of its class (the nodes in the order their classes first appear)
const group = (name: string, ...objects: TemplateNode[]): TemplateNode => {
  const byClass = new Map<IfcClass, TemplateNode[]>()
  for (const item of objects) {
    const ifcClass = item.ifcClass ?? 'IfcDistributionElementType'
    byClass.set(ifcClass, [...(byClass.get(ifcClass) ?? []), item])
  }
  return { kind: 'group', name, children: [...byClass].map(([ifcClass, children]) => ({ kind: 'type' as const, name: ifcClass, ifcClass, children })) }
}
const category = (name: string, ...children: TemplateNode[]): TemplateNode => ({ kind: 'category', name, children })

// What every pipe network has: the same few Objekte under each distribution
const network = (pipe: string, ...more: TemplateNode[]): TemplateNode[] => [
  object(pipe, 'IfcPipeSegmentType'),
  object('Rohrformstück', 'IfcPipeFittingType'),
  object('Absperrarmatur', 'IfcValveType'),
  object('Kugelhahn', 'IfcValveType'),
  object('Rückschlagventil', 'IfcValveType'),
  object('Schmutzfänger', 'IfcValveType'),
  ...more,
  object('Brandschott'),
  object('Dämmung Rohrleitung'),
  object('Befestigung und Schallschutz'),
]

// The same for the air ducts
const duct = (shape: string): TemplateNode[] => [
  object(`Luftkanal ${shape}`, 'IfcDuctSegmentType'),
  object('Luftkanalformstück', 'IfcDuctFittingType'),
  object('Schalldämpfer', 'IfcDuctSilencerType'),
  object('Brandschutzklappe', 'IfcDamperType'),
  object('Rauchschutzklappe', 'IfcDamperType'),
  object('Volumenstromregler', 'IfcDamperType'),
  object('Dämmung Luftkanal'),
  object('Befestigung und Schallschutz'),
]

export const VORLAGE_TGA_TITLE = 'Vorlage Anlagenstruktur HLS'

export const VORLAGE_TGA: TemplateNode[] = [
  category(
    'Abwasseranlagen',
    group(
      'Grundleitungen und Abläufe',
      object('Grundleitung', 'IfcPipeSegmentType'),
      object('Grundleitungsformstück', 'IfcPipeFittingType'),
      object('Revisionsschacht', 'IfcDistributionChamberElementType'),
      object('Sammelschacht', 'IfcDistributionChamberElementType'),
      object('Reinigungsöffnung'),
      object('Bodenablauf', 'IfcWasteTerminalType'),
      object('Hofablauf', 'IfcWasteTerminalType'),
      object('Entwässerungsrinne', 'IfcWasteTerminalType'),
      object('Rückstauverschluss', 'IfcValveType'),
      object('Durchführung'),
    ),
    group(
      'Abwasserleitungen',
      object('Fallleitung', 'IfcPipeSegmentType'),
      object('Sammelleitung', 'IfcPipeSegmentType'),
      object('Anschlussleitung', 'IfcPipeSegmentType'),
      object('Lüftungsleitung', 'IfcPipeSegmentType'),
      object('Regenfallrohr', 'IfcPipeSegmentType'),
      object('Kondensatleitung', 'IfcPipeSegmentType'),
      object('Abwasserformstück', 'IfcPipeFittingType'),
      object('Entlüftungskopf', 'IfcStackTerminalType'),
      object('Dachablauf', 'IfcWasteTerminalType'),
      object('Brandschott'),
      object('Befestigung und Schallschutz'),
    ),
    group(
      'Abwasserbehandlung- und Hebeanlagen',
      object('Abwasserhebeanlage', 'IfcPumpType'),
      object('Tauchpumpe', 'IfcPumpType'),
      object('Regenwasserhebeanlage', 'IfcPumpType'),
      object('Regenwasserrückhaltung', 'IfcTankType'),
      object('Fettabscheider', 'IfcInterceptorType'),
      object('Leichtflüssigkeitsabscheider', 'IfcInterceptorType'),
    ),
  ),
  category(
    'Wasseranlagen',
    group(
      'Zentraltechnik',
      object('Hausanschlussarmatur', 'IfcValveType'),
      object('Wasserzähler', 'IfcFlowMeterType'),
      object('Wasserverteiler'),
      object('Wasserfilter', 'IfcFilterType'),
      object('Enthärtungsanlage'),
      object('Druckerhöhungsanlage', 'IfcPumpType'),
      object('Druckbehälter', 'IfcTankType'),
      object('Trinkwassertrennstation', 'IfcValveType'),
      object('Zirkulationspumpe', 'IfcPumpType'),
      object('Trinkwassererwärmer', 'IfcTankType'),
      object('Frischwasserstation', 'IfcHeatExchangerType'),
    ),
    group('Verteilung', ...network('Rohrleitung und Zubehör', object('Hygienearmatur', 'IfcValveType'), object('Druckminderer', 'IfcValveType'), object('Strangregulierventil', 'IfcValveType'), object('Schwingungsdämpfer', 'IfcVibrationIsolatorType'))),
    group(
      'Sanitärräume',
      object('Anbindeleitung', 'IfcPipeSegmentType'),
      object('Waschtisch', 'IfcSanitaryTerminalType'),
      object('WC', 'IfcSanitaryTerminalType'),
      object('Urinal', 'IfcSanitaryTerminalType'),
      object('Dusche', 'IfcSanitaryTerminalType'),
      object('Badewanne', 'IfcSanitaryTerminalType'),
      object('Bidet', 'IfcSanitaryTerminalType'),
      object('Spülkasten', 'IfcSanitaryTerminalType'),
      object('Ausgussbecken', 'IfcSanitaryTerminalType'),
      object('Spülbecken', 'IfcSanitaryTerminalType'),
      object('Dezentrale Warmwassererzeugung'),
    ),
    group('Installationswände', object('Vorsatzschale', 'IfcBuildingElementProxyType'), object('Trennwand', 'IfcBuildingElementProxyType')),
  ),
  category(
    'Gasanlagen',
    group('Gasleitungen', object('Gasleitung', 'IfcPipeSegmentType'), object('Gasformstück', 'IfcPipeFittingType'), object('Gasdruckregler', 'IfcValveType'), object('Absperreinrichtung', 'IfcValveType'), object('Gaszähler', 'IfcFlowMeterType')),
    group(
      'Technische Gase',
      object('Gasflaschenanschlussarmatur', 'IfcValveType'),
      ...network('Gasleitung Kupfer', object('Entnahmearmatur', 'IfcValveType')),
    ),
    group('Medizinische Gase', object('Medizingasentnahmestelle', 'IfcMedicalDeviceType')),
  ),
  category(
    'Wärmeversorgungsanlagen',
    group(
      'Wärmeerzeugung',
      object('Heizkessel', 'IfcBoilerType'),
      object('Pelletkessel', 'IfcBoilerType'),
      object('Brenner', 'IfcBurnerType'),
      object('Blockheizkraftwerk', 'IfcEngineType'),
      object('Solarkollektor', 'IfcSolarDeviceType'),
      object('Wärmepumpe'),
      object('Fernwärmeübergabestation'),
      object('Trinkwasserspeicher', 'IfcTankType'),
      object('Hygienespeicher', 'IfcTankType'),
      object('Abgasanlage'),
    ),
    group(
      'Zentraltechnik',
      object('Nassläuferpumpe', 'IfcPumpType'),
      object('Inline-Pumpe', 'IfcPumpType'),
      object('Normpumpe', 'IfcPumpType'),
      object('Doppelpumpe', 'IfcPumpType'),
      object('Heizkreisverteiler'),
      object('Pufferspeicher', 'IfcTankType'),
      object('Hydraulische Weiche'),
      object('Ausdehnungsgefäß', 'IfcTankType'),
      object('Entgasung'),
      object('Nachspeiseeinrichtung', 'IfcValveType'),
      object('Plattenwärmetauscher', 'IfcHeatExchangerType'),
      object('Wärmemengenzähler', 'IfcFlowMeterType'),
    ),
    group('Wärmeverteilung', ...network('Rohrleitung und Zubehör', object('Regelarmatur', 'IfcValveType'), object('Strangregulierventil', 'IfcValveType'), object('Sicherheitsventil', 'IfcValveType'), object('Schwingungsdämpfer', 'IfcVibrationIsolatorType'))),
    group(
      'Heizflächen',
      object('Flachheizkörper', 'IfcSpaceHeaterType'),
      object('Röhrenheizkörper', 'IfcSpaceHeaterType'),
      object('Konvektor', 'IfcSpaceHeaterType'),
      object('Fußbodenheizung'),
      object('Deckenstrahlplatte'),
      object('Thermostatventil', 'IfcValveType'),
    ),
  ),
  category(
    'Lüftungsanlagen',
    group(
      'Kompaktlüftungsgeräte und Ventilatoren',
      object('Kompaktlüftungsgerät', 'IfcUnitaryEquipmentType'),
      object('Ventilator', 'IfcFanType'),
      object('Entrauchungsventilator', 'IfcFanType'),
      object('Wärmerückgewinnung', 'IfcAirToAirHeatRecoveryType'),
      object('Luftfilter', 'IfcFilterType'),
      object('Lufterhitzer', 'IfcCoilType'),
    ),
    group('Umluftanlagen', object('Umluftgerät', 'IfcUnitaryEquipmentType'), object('Umluftventilator', 'IfcFanType')),
    group('Luftverteilung rechteckig', ...duct('rechteckig'), object('VAV-Box', 'IfcAirTerminalBoxType')),
    group('Luftverteilung rund (Stahl verzinkt)', ...duct('rund')),
    group('Luftverteilung rund (Kunststoff)', ...duct('rund Kunststoff')),
    group(
      'Luftdurchlässe',
      object('Lüftungsgitter', 'IfcAirTerminalType'),
      object('Tellerventil', 'IfcAirTerminalType'),
      object('Drallauslass', 'IfcAirTerminalType'),
      object('Induktionsauslass', 'IfcAirTerminalType'),
      object('Wetterschutzgitter', 'IfcAirTerminalType'),
      object('Lüftungsdecke', 'IfcAirTerminalType'),
    ),
  ),
  category(
    'Klimaanlagen',
    group('Teilklimaanlagen', object('RLT-Gerät', 'IfcUnitaryEquipmentType'), object('Befeuchter', 'IfcHumidifierType')),
    group('Vollklimaanlagen', object('Klimazentralgerät', 'IfcUnitaryEquipmentType'), object('Entfeuchter'), object('Verdunstungskühler', 'IfcEvaporativeCoolerType'), object('Kühlregister', 'IfcCoilType')),
  ),
  category(
    'Kälteanlagen',
    group(
      'Kälteerzeugung',
      object('Kaltwassersatz', 'IfcChillerType'),
      object('Kältemittelverdichter', 'IfcCompressorType'),
      object('Verflüssiger', 'IfcCondenserType'),
      object('Verdampfer', 'IfcEvaporatorType'),
      object('Rohrbündelwärmetauscher', 'IfcTubeBundleType'),
      object('Rückkühler', 'IfcCoolingTowerType'),
    ),
    group(
      'Zentraltechnik',
      object('Nassläuferpumpe', 'IfcPumpType'),
      object('Inline-Pumpe', 'IfcPumpType'),
      object('Normpumpe', 'IfcPumpType'),
      object('Doppelpumpe', 'IfcPumpType'),
      object('Kaltwasserverteiler'),
      object('Kaltwasser-Pufferspeicher', 'IfcTankType'),
      object('Nachspeiseeinrichtung', 'IfcValveType'),
      object('Kältemengenzähler', 'IfcFlowMeterType'),
    ),
    group('Kälteverteilung', ...network('Kühlwasserleitung', object('Kältemittelleitung', 'IfcPipeSegmentType'), object('Regelarmatur', 'IfcValveType'))),
    group('Raumkühlung', object('Kühldecke'), object('Kühlbalken', 'IfcCooledBeamType')),
  ),
  category(
    'Druckluftanlagen',
    group('Drucklufterzeugung', object('Druckluftkompressor', 'IfcCompressorType')),
    group('Druckluftzentraltechnik', object('Drucklufttrockner'), object('Druckluftspeicher', 'IfcTankType'), object('Kondensataufbereitung')),
    group('Druckluftverteilung', ...network('Druckluftleitung', object('Entnahmearmatur', 'IfcValveType'))),
  ),
  category(
    'VE-Wasseranlagen',
    group('Entsalzung', object('Umkehrosmoseanlage')),
    group('Zentraltechnik', object('Zirkulationspumpe', 'IfcPumpType'), object('UV-Anlage')),
    group('Verteilung', ...network('VE-Wasserleitung', object('Entnahmearmatur', 'IfcValveType'))),
  ),
  category(
    'Löschwasseranlagen',
    group('Löschwasserbereitstellung', object('Druckerhöhungsanlage', 'IfcPumpType'), object('Trennstation', 'IfcValveType'), object('Löschwasserbehälter', 'IfcTankType')),
    group('Löschwasserverteilung', ...network('Löschwasserleitung'), object('Wandhydrant', 'IfcFireSuppressionTerminalType'), object('Sprinkler', 'IfcFireSuppressionTerminalType')),
  ),
  category(
    'Küchen-, Wäscherei- und badetechnische Anlagen',
    group('Küchentechnische Anlagen', object('Geschirrspüleinrichtung'), object('Großkücheneinrichtung')),
    group('Wäscherei-, Reinigungs- und badetechnische Anlagen', object('Wäschereianlage'), object('Sterilisationsanlage')),
  ),
  category(
    'Mess-, Steuer- und Regeltechnik',
    group(
      'Feldgeräte',
      object('Temperaturfühler', 'IfcSensorType'),
      object('Stellantrieb', 'IfcActuatorType'),
      object('Regler', 'IfcControllerType'),
      object('Durchflussanzeiger', 'IfcFlowInstrumentType'),
      object('Störmeldeeinrichtung', 'IfcAlarmType'),
      object('Raumbediengerät', 'IfcUnitaryControlElementType'),
    ),
  ),
]
