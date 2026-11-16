// Form definition for the Project setup panel.
// To add a group: append it to SETUP_GROUPS and add its translations to src/locales.
// Keys: setup.group.<id>, setup.field.<id>, setup.hint.<id>, setup.option.<field>.<value>

export type FieldType = 'text' | 'textarea' | 'select' | 'date'

export interface SetupField {
  id: string
  type: FieldType
  options?: readonly string[]
}

export interface SetupGroup {
  id: string
  fields: readonly SetupField[]
}

export const SETUP_GROUPS: readonly SetupGroup[] = [
  {
    id: 'general',
    fields: [
      { id: 'projectNumber', type: 'text' },
      { id: 'projectName', type: 'text' },
      { id: 'projectShortName', type: 'text' },
      { id: 'projectDescription', type: 'textarea' },
      { id: 'buildingProject', type: 'text' },
      { id: 'projectType', type: 'select', options: ['newBuild', 'conversion', 'refurbishment', 'extension'] },
      { id: 'buildingUse', type: 'select', options: ['residential', 'office', 'school', 'hospital', 'industrial', 'kindergarten', 'other'] },
      { id: 'projectStatus', type: 'select', options: ['preparation', 'planning', 'execution', 'completed'] },
      { id: 'projectStart', type: 'date' },
      { id: 'projectEnd', type: 'date' },
      { id: 'projectLanguage', type: 'select', options: ['de', 'en', 'es'] },
      { id: 'projectReference', type: 'text' },
      { id: 'hoaiPhase', type: 'select', options: ['lp0', 'lp1', 'lp2', 'lp3', 'lp4', 'lp5', 'lp6', 'lp7', 'lp8', 'lp9'] },
      { id: 'internalNotes', type: 'textarea' },
    ],
  },
  {
    id: 'location',
    fields: [
      { id: 'address', type: 'text' },
      { id: 'street', type: 'text' },
      { id: 'postalCity', type: 'text' },
      { id: 'stateCountry', type: 'text' },
      { id: 'cadastral', type: 'text' },
      { id: 'plotNumber', type: 'text' },
      { id: 'coordinates', type: 'text' },
      { id: 'horizontalDatum', type: 'text' },
      { id: 'verticalDatum', type: 'text' },
      { id: 'elevationZeroRef', type: 'text' },
    ],
  },
  {
    id: 'participants',
    fields: [
      { id: 'client', type: 'text' },
      { id: 'clientAddress', type: 'text' },
      { id: 'owner', type: 'text' },
      { id: 'contractor', type: 'text' },
      { id: 'generalPlanner', type: 'text' },
      { id: 'projectManager', type: 'text' },
      { id: 'deputyManager', type: 'text' },
      { id: 'bimManager', type: 'text' },
      { id: 'bimCoordinator', type: 'text' },
      { id: 'bimDisciplineCoordinator', type: 'text' },
      { id: 'bimModelAuthor', type: 'text' },
      { id: 'leadDrafter', type: 'text' },
      { id: 'plannerArchitecture', type: 'text' },
      { id: 'plannerStructure', type: 'text' },
      { id: 'plannerMEP', type: 'text' },
      { id: 'reviewer', type: 'text' },
      { id: 'contacts', type: 'textarea' },
    ],
  },
  {
    id: 'bimOrganisation',
    fields: [
      { id: 'bimUseCases', type: 'textarea' },
      { id: 'bimGoals', type: 'textarea' },
      { id: 'aiaDocument', type: 'text' },
      { id: 'bapDocument', type: 'text' },
      { id: 'bimStandard', type: 'text' },
      { id: 'roleMatrix', type: 'text' },
      { id: 'projectStructure', type: 'text' },
      { id: 'discModelStructure', type: 'textarea' },
      { id: 'modelSplit', type: 'text' },
      { id: 'infoRequirements', type: 'textarea' },
      { id: 'loinRequirements', type: 'text' },
      { id: 'modellingGuideline', type: 'text' },
      { id: 'coordinationProcess', type: 'textarea' },
      { id: 'approvalProcess', type: 'textarea' },
      { id: 'qaProcess', type: 'textarea' },
      { id: 'changeManagement', type: 'textarea' },
    ],
  },
  {
    id: 'coordinates',
    fields: [
      { id: 'crs', type: 'text' },
      { id: 'projectOrigin', type: 'text' },
      { id: 'surveyPoint', type: 'text' },
      { id: 'refPointXYZ', type: 'text' },
      { id: 'elevationZeroEquiv', type: 'text' },
      { id: 'projectNorth', type: 'text' },
      { id: 'trueNorth', type: 'text' },
      { id: 'rotationAngle', type: 'text' },
      { id: 'lengthUnit', type: 'select', options: ['mm', 'cm', 'm'] },
      { id: 'areaUnit', type: 'select', options: ['cm²', 'm²'] },
      { id: 'volumeUnit', type: 'select', options: ['cm³', 'm³'] },
      { id: 'accuracy', type: 'text' },
      { id: 'coordResponsible', type: 'text' },
      { id: 'coordApproval', type: 'text' },
    ],
  },
  {
    id: 'buildingStructure',
    fields: [
      { id: 'buildingNumber', type: 'text' },
      { id: 'buildingName', type: 'text' },
      { id: 'buildingParts', type: 'text' },
      { id: 'constructionPhases', type: 'text' },
      { id: 'storeyStructure', type: 'textarea' },
      { id: 'storeyNames', type: 'text' },
      { id: 'storeyHeights', type: 'text' },
      { id: 'buildingClass', type: 'text' },
      { id: 'roomNumbering', type: 'text' },
      { id: 'roomNameStandard', type: 'text' },
      { id: 'roomZones', type: 'text' },
      { id: 'mepSystemStructure', type: 'text' },
      { id: 'systemLabelling', type: 'text' },
      { id: 'areaLabelling', type: 'text' },
    ],
  },
  {
    id: 'disciplines',
    fields: [
      { id: 'disciplines', type: 'text' },
      { id: 'mepTrades', type: 'text' },
      { id: 'din276', type: 'text' },
      { id: 'scopeOfServices', type: 'textarea' },
      { id: 'modelResponsibility', type: 'textarea' },
      { id: 'calcScope', type: 'text' },
      { id: 'interfaces', type: 'textarea' },
      { id: 'existingModel', type: 'text' },
      { id: 'demolitionPlanning', type: 'text' },
      { id: 'buildingPhases', type: 'text' },
    ],
  },
  {
    id: 'standards',
    fields: [
      { id: 'revitVersion', type: 'select', options: ['2022', '2023', '2024', '2025', '2026'] },
      { id: 'revitTemplate', type: 'text' },
      { id: 'modellingSoftware', type: 'text' },
      { id: 'ifcVersion', type: 'select', options: ['IFC2x3', 'IFC4', 'IFC4.3'] },
      { id: 'ifcExportConfig', type: 'text' },
      { id: 'classification', type: 'text' },
      { id: 'parameterStandard', type: 'text' },
      { id: 'sharedParamFile', type: 'text' },
      { id: 'unitStandard', type: 'text' },
      { id: 'familyStandard', type: 'text' },
      { id: 'namingConvention', type: 'text' },
      { id: 'modelAccuracy', type: 'text' },
      { id: 'interopRequirements', type: 'text' },
      { id: 'idsRules', type: 'text' },
      { id: 'softwareVersions', type: 'text' },
    ],
  },
  {
    id: 'cde',
    fields: [
      { id: 'cdePlatform', type: 'text' },
      { id: 'cdeProjectId', type: 'text' },
      { id: 'folderStructure', type: 'textarea' },
      { id: 'accessRights', type: 'textarea' },
      { id: 'containerNaming', type: 'text' },
      { id: 'workStatus', type: 'text' },
      { id: 'versionScheme', type: 'text' },
      { id: 'releaseProcedure', type: 'text' },
      { id: 'exchangeFormats', type: 'text' },
      { id: 'exchangeInterval', type: 'text' },
      { id: 'backup', type: 'text' },
      { id: 'archiving', type: 'text' },
      { id: 'commPlatform', type: 'text' },
    ],
  },
  {
    id: 'coordination',
    fields: [
      { id: 'federatedModel', type: 'text' },
      { id: 'deliveryDates', type: 'textarea' },
      { id: 'coordIntervals', type: 'text' },
      { id: 'clashRules', type: 'textarea' },
      { id: 'clashTolerances', type: 'text' },
      { id: 'issueSystem', type: 'text' },
      { id: 'qaResponsible', type: 'text' },
      { id: 'dataQualityRules', type: 'textarea' },
      { id: 'modelApprovalStatus', type: 'text' },
      { id: 'checkReports', type: 'text' },
      { id: 'handoverCriteria', type: 'textarea' },
    ],
  },
  {
    id: 'handover',
    fields: [
      { id: 'milestones', type: 'textarea' },
      { id: 'hoaiPlan', type: 'text' },
      { id: 'midp', type: 'textarea' },
      { id: 'budget', type: 'text' },
      { id: 'costStructure', type: 'text' },
      { id: 'req4D', type: 'text' },
      { id: 'req5D', type: 'text' },
      { id: 'sustainability', type: 'text' },
      { id: 'operationsData', type: 'text' },
      { id: 'asBuilt', type: 'text' },
      { id: 'handoverFormats', type: 'text' },
      { id: 'dataRetention', type: 'text' },
    ],
  },
]

// Ids accepted when reading a setup back from an IFC file
export const SETUP_FIELD_IDS: ReadonlySet<string> = new Set(
  SETUP_GROUPS.flatMap(group => group.fields.map(field => field.id))
)
