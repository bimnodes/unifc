// P2.0 prototype: the Vorlage «HLS» for the Vorlage view: Kategorie > Untergruppe > Objekt (no Anlage level). Only what concerns Heizung, Lüftung, Sanitär in DIN 276:2018-12
// KG 400: the Kategorie is the second level (410, 420, 430), the Untergruppe the third (411, 412 ...), the Objekte are our own fourth level. The KG number is part of the name,
// so the numbers shown beside them (1, 1.1 ...) keep their own order. Elektro and Gebäudeautomation are left out for now. The Objekte are TYPES: no Exemplare.
//
// To check against the standard text: the exact title of KG 430 (written «Raumlufttechnische Anlagen» here), and the KG of Aussparungen und Durchbrüche: the secondary sources found
// give none (KG 344 is «Innenwandöffnungen», KG 374 «Anlagen des Wasserbaus»), so that Kategorie carries no number yet.
import type { IfcClass, TemplateNode } from './model.ts'

const object = (name: string, ifcClass: IfcClass = 'IfcDistributionElement'): TemplateNode => ({ kind: 'family', name, ifcClass })
const group = (name: string, ...children: TemplateNode[]): TemplateNode => ({ kind: 'group', name, children })
const category = (name: string, ...children: TemplateNode[]): TemplateNode => ({ kind: 'category', name, children })

export const VORLAGE_TGA_TITLE = 'Vorlage Anlagenstruktur HLS'

export const VORLAGE_TGA: TemplateNode[] = [
  category(
    '410 Abwasser-, Wasser-, Gasanlagen',
    group(
      '411 Abwasseranlagen',
      object('Grundleitung', 'IfcPipeSegment'),
      object('Fallleitung', 'IfcPipeSegment'),
      object('Sammelleitung', 'IfcPipeSegment'),
      object('Lüftungsleitung', 'IfcPipeSegment'),
      object('Regenfallrohr', 'IfcPipeSegment'),
      object('Revisionsschacht'),
      object('Reinigungsöffnung'),
      object('Rückstauverschluss', 'IfcValve'),
      object('Bodenablauf'),
      object('Dachablauf'),
      object('Abwasserhebeanlage', 'IfcPump'),
      object('Fettabscheider', 'IfcTank'),
      object('Leichtflüssigkeitsabscheider', 'IfcTank'),
    ),
    group(
      '412 Wasseranlagen',
      object('Hausanschluss'),
      object('Wasserzähler', 'IfcFlowMeter'),
      object('Wasserverteiler'),
      object('Wasserbehandlungsanlage'),
      object('Druckerhöhungsanlage', 'IfcPump'),
      object('Trinkwassererwärmer', 'IfcTank'),
      object('Zirkulationspumpe', 'IfcPump'),
      object('Rohrleitung und Zubehör', 'IfcPipeSegment'),
      object('Absperrarmatur', 'IfcValve'),
      object('Hygienearmatur', 'IfcValve'),
      object('Dämmung Rohrleitung'),
      object('Befestigung und Schallschutz'),
      object('Waschtisch'),
      object('WC'),
      object('Urinal'),
      object('Dusche'),
      object('Ausgussbecken'),
    ),
    group('413 Gasanlagen', object('Gasleitung', 'IfcPipeSegment'), object('Gasdruckregler', 'IfcValve'), object('Gaszähler', 'IfcFlowMeter'), object('Absperreinrichtung', 'IfcValve')),
  ),
  category(
    '420 Wärmeversorgungsanlagen',
    group('421 Wärmeerzeugungsanlagen', object('Heizkessel', 'IfcBoiler'), object('Wärmepumpe'), object('Fernwärmeübergabestation'), object('Pufferspeicher', 'IfcTank'), object('Abgasanlage')),
    group(
      '422 Wärmeverteilnetze',
      object('Heizungspumpe', 'IfcPump'),
      object('Verteiler und Sammler'),
      object('Rohrleitung und Zubehör', 'IfcPipeSegment'),
      object('Regelarmatur', 'IfcValve'),
      object('Wärmemengenzähler', 'IfcFlowMeter'),
      object('Ausdehnungsgefäß', 'IfcTank'),
      object('Dämmung Rohrleitung'),
    ),
    group('423 Raumheizflächen', object('Heizkörper'), object('Flächenheizung'), object('Thermostatventil', 'IfcValve')),
  ),
  category(
    '430 Raumlufttechnische Anlagen',
    group(
      '431 Lüftungsanlagen',
      object('Zu- und Abluftgerät'),
      object('Ventilator'),
      object('Wärmerückgewinnung'),
      object('Luftfilter'),
      object('Luftkanal'),
      object('Brandschutzklappe'),
      object('Volumenstromregler'),
      object('Schalldämpfer'),
      object('Zuluftdurchlass'),
      object('Abluftventil'),
      object('Außenluftdurchlass'),
    ),
    group('433 Klimaanlagen', object('Klimazentralgerät'), object('Befeuchter'), object('Entfeuchter')),
    group('434 Kälteanlagen', object('Kaltwassersatz'), object('Rückkühler'), object('Kältespeicher', 'IfcTank'), object('Kaltwasserpumpe', 'IfcPump'), object('Rohrleitung und Zubehör', 'IfcPipeSegment'), object('Regelarmatur', 'IfcValve'), object('Kältemengenzähler', 'IfcFlowMeter'), object('Kühldecke')),
  ),
  category(
    'Aussparungen und Durchbrüche',
    group(
      'Wanddurchbrüche',
      object('Wanddurchbruch rund', 'IfcBuildingElementProxy'),
      object('Wanddurchbruch rechteckig', 'IfcBuildingElementProxy'),
      object('Wanddurchbruch mit Brandschutz', 'IfcBuildingElementProxy'),
    ),
    group(
      'Deckendurchbrüche',
      object('Deckendurchbruch rund', 'IfcBuildingElementProxy'),
      object('Deckendurchbruch rechteckig', 'IfcBuildingElementProxy'),
      object('Deckendurchbruch mit Brandschutz', 'IfcBuildingElementProxy'),
      object('Schachtöffnung', 'IfcBuildingElementProxy'),
    ),
    group('Schlitze und Nischen', object('Wandschlitz', 'IfcBuildingElementProxy'), object('Wandnische', 'IfcBuildingElementProxy')),
    group('Sonstige Durchführungen', object('Dachdurchführung', 'IfcBuildingElementProxy'), object('Bodendurchführung', 'IfcBuildingElementProxy')),
  ),
]
