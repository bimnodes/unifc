// What a person reads for an IFC type: its name in the language of the app. The IFC name (IfcPumpType) is shown beside it, small and grey; it is what the file stores and never changes.
import type { Language } from '../hooks/useLanguage'
import type { IfcClass } from './model.ts'

type Names = readonly [de: string, en: string, es: string]

const NAMES: Record<IfcClass, Names> = {
  IfcPumpType: ['Pumpe', 'Pump', 'Bomba'],
  IfcValveType: ['Armatur / Ventil', 'Valve', 'Válvula'],
  IfcPipeSegmentType: ['Rohrleitung', 'Pipe segment', 'Tubería'],
  IfcPipeFittingType: ['Rohrformstück', 'Pipe fitting', 'Accesorio de tubería'],
  IfcTankType: ['Behälter', 'Tank', 'Depósito'],
  IfcFlowMeterType: ['Zähler / Durchflussmesser', 'Flow meter', 'Contador / caudalímetro'],
  IfcVibrationIsolatorType: ['Schwingungsdämpfer', 'Vibration isolator', 'Aislador de vibraciones'],
  IfcDistributionChamberElementType: ['Verteilerschacht', 'Distribution chamber', 'Cámara de distribución'],
  IfcBuildingElementProxyType: ['Allgemeines Bauteil', 'Generic building element', 'Elemento genérico'],
  IfcDistributionElementType: ['Allgemeines TGA-Element', 'Generic distribution element', 'Elemento de distribución genérico'],
  IfcBoilerType: ['Heizkessel', 'Boiler', 'Caldera'],
  IfcBurnerType: ['Brenner', 'Burner', 'Quemador'],
  IfcChillerType: ['Kältemaschine', 'Chiller', 'Enfriadora'],
  IfcCoilType: ['Register (Lufterhitzer/-kühler)', 'Coil', 'Batería'],
  IfcCompressorType: ['Verdichter', 'Compressor', 'Compresor'],
  IfcCondenserType: ['Verflüssiger', 'Condenser', 'Condensador'],
  IfcCooledBeamType: ['Kühlbalken', 'Cooled beam', 'Viga fría'],
  IfcCoolingTowerType: ['Kühlturm', 'Cooling tower', 'Torre de refrigeración'],
  IfcEngineType: ['Motor', 'Engine', 'Motor de combustión'],
  IfcEvaporativeCoolerType: ['Verdunstungskühler', 'Evaporative cooler', 'Enfriador evaporativo'],
  IfcEvaporatorType: ['Verdampfer', 'Evaporator', 'Evaporador'],
  IfcHeatExchangerType: ['Wärmeübertrager', 'Heat exchanger', 'Intercambiador de calor'],
  IfcSolarDeviceType: ['Solaranlage', 'Solar device', 'Equipo solar'],
  IfcSpaceHeaterType: ['Heizkörper', 'Space heater', 'Radiador'],
  IfcTubeBundleType: ['Rohrbündel', 'Tube bundle', 'Haz de tubos'],
  IfcUnitaryEquipmentType: ['Kompaktgerät', 'Unitary equipment', 'Equipo compacto'],
  IfcAirTerminalType: ['Luftdurchlass', 'Air terminal', 'Terminal de aire'],
  IfcAirTerminalBoxType: ['Volumenstromregler', 'Air terminal box', 'Caja de aire'],
  IfcAirToAirHeatRecoveryType: ['Wärmerückgewinnung', 'Air-to-air heat recovery', 'Recuperador de calor'],
  IfcDamperType: ['Klappe', 'Damper', 'Compuerta'],
  IfcDuctFittingType: ['Kanalformstück', 'Duct fitting', 'Accesorio de conducto'],
  IfcDuctSegmentType: ['Luftkanal', 'Duct segment', 'Conducto'],
  IfcDuctSilencerType: ['Schalldämpfer', 'Duct silencer', 'Silenciador'],
  IfcFanType: ['Ventilator', 'Fan', 'Ventilador'],
  IfcFilterType: ['Filter', 'Filter', 'Filtro'],
  IfcHumidifierType: ['Befeuchter', 'Humidifier', 'Humidificador'],
  IfcSanitaryTerminalType: ['Sanitärobjekt', 'Sanitary terminal', 'Aparato sanitario'],
  IfcWasteTerminalType: ['Ablauf', 'Waste terminal', 'Desagüe'],
  IfcStackTerminalType: ['Fallrohr-Abschluss', 'Stack terminal', 'Terminal de bajante'],
  IfcInterceptorType: ['Abscheider', 'Interceptor', 'Separador'],
  IfcFireSuppressionTerminalType: ['Löschendgerät', 'Fire suppression terminal', 'Terminal de extinción'],
  IfcMedicalDeviceType: ['Medizinisches Gerät', 'Medical device', 'Equipo médico'],
  IfcSensorType: ['Sensor', 'Sensor', 'Sensor'],
  IfcActuatorType: ['Stellantrieb', 'Actuator', 'Actuador'],
  IfcControllerType: ['Regler', 'Controller', 'Controlador'],
  IfcFlowInstrumentType: ['Messgerät', 'Flow instrument', 'Instrumento de medida'],
  IfcAlarmType: ['Alarm', 'Alarm', 'Alarma'],
  IfcUnitaryControlElementType: ['Regel- und Steuergerät', 'Unitary control element', 'Elemento de control'],
}

const INDEX: Record<Language, 0 | 1 | 2> = { de: 0, en: 1, es: 2 }

// The name of an IFC type in the language; what is not a known type comes back as it is
export function classLabel(ifcClass: string, language: Language): string {
  const names = (NAMES as Record<string, Names | undefined>)[ifcClass]
  return names ? names[INDEX[language]] : ifcClass
}

// For places that cannot style (a drop-down option): "Pumpe (IfcPumpType)"
export function classLabelWithIfc(ifcClass: string, language: Language): string {
  const label = classLabel(ifcClass, language)
  return label === ifcClass ? ifcClass : `${label} (${ifcClass})`
}

