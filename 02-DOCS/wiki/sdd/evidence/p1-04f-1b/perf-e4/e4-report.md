## Ciclo completo (pico adicional del peor guardado de cada ejecución, MiB; duraciones en ms; decodificaciones por guardado)

| Escenario | Abierto | Versión | n | Pico en escritura | Pico posterior (3 s) | **Pico conjunto** | RSS absoluta conjunta | ms clic → `close()` (guardados) | ms ocupados tras `close()` (guardados) | Tarea larga máxima tras `close()` (por ejecución) | Decodificaciones de más de 1 MiB de clic al fin de la ventana | RSS retenida tras GC (extra) | Heap JS retenido (extra) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| existing-shared | 50.4 | ecaf587 | 5 | 714 (máx 714; rango 660–714) | 504 (máx 505; rango 502–505) | **714 (máx 714; rango 660–714)** | 1037 (máx 1040; rango 982–1040) | 496 (máx 1025; rango 418–1025) | 1174 (máx 1420; rango 969–1420) | 1399 (máx 1420; rango 1349–1420) | 14 (máx 16; rango 14–16) (antes de `close()`: 3 (máx 3; rango 2–3)) | 277 (máx 280; rango 276–280) | 2 (máx 2; rango 2–2) |
| existing-shared | 50.4 | E4 | 5 | 806 (máx 855; rango 746–855) | 879 (máx 926; rango 855–926) | **879 (máx 926; rango 855–926)** | 1148 (máx 1192; rango 1124–1192) | 506 (máx 1024; rango 427–1024) | 814 (máx 1059; rango 600–1059) | 1031 (máx 1059; rango 1017–1059) | 7 (máx 9; rango 7–9) (antes de `close()`: 3 (máx 3; rango 2–3)) | 177 (máx 179; rango 174–179) | 2 (máx 2; rango 2–2) |
| plain | 50.4 | ecaf587 | 5 | 363 (máx 420; rango 352–420) | 505 (máx 505; rango 504–505) | **505 (máx 505; rango 504–505)** | 984 (máx 985; rango 978–985) | 481 (máx 671; rango 423–671) | 1205 (máx 1439; rango 1008–1439) | 1403 (máx 1439; rango 1343–1439) | 14 (máx 16; rango 14–16) (antes de `close()`: 3 (máx 3; rango 2–3)) | 277 (máx 278; rango 275–278) | 2 (máx 2; rango 2–2) |
| plain | 50.4 | E4 | 5 | 390 (máx 424; rango 351–424) | 454 (máx 455; rango 446–455) | **454 (máx 455; rango 446–455)** | 886 (máx 893; rango 883–893) | 507 (máx 686; rango 430–686) | 808 (máx 1100; rango 643–1100) | 1014 (máx 1100; rango 992–1100) | 7 (máx 9; rango 7–9) (antes de `close()`: 3 (máx 3; rango 2–3)) | 179 (máx 182; rango 175–182) | 2 (máx 2; rango 2–2) |
| plain | 100.8 | ecaf587 | 4 | 628 (máx 653; rango 603–653) | 861 (máx 870; rango 840–870) | **861 (máx 870; rango 840–870)** | 1545 (máx 1557; rango 1526–1557) | 917 (máx 1314; rango 805–1314) | 2409 (máx 2870; rango 1993–2870) | 2856 (máx 2870; rango 2568–2870) | 14 (máx 16; rango 14–16) (antes de `close()`: 3 (máx 3; rango 2–3)) | 480 (máx 482; rango 479–482) | 2 (máx 2; rango 2–2) |
| plain | 100.8 | E4 | 4 | 759 (máx 766; rango 641–766) | 949 (máx 965; rango 908–965) | **949 (máx 965; rango 908–965)** | 1488 (máx 1532; rango 1481–1532) | 970 (máx 1332; rango 804–1332) | 1618 (máx 2118; rango 1225–2118) | 2056 (máx 2118; rango 1992–2118) | 7 (máx 9; rango 7–9) (antes de `close()`: 3 (máx 3; rango 2–3)) | 277 (máx 277; rango 268–277) | 2 (máx 2; rango 2–2) |
| semicolon | 50.4 | ecaf587 | 5 | 910 (máx 964; rango 821–964) | 840 (máx 967; rango 803–967) | **910 (máx 967; rango 834–967)** | 1355 (máx 1438; rango 1286–1438) | 495 (máx 1006; rango 425–1006) | 1177 (máx 1461; rango 1006–1461) | 1389 (máx 1461; rango 1329–1461) | 14 (máx 16; rango 14–16) (antes de `close()`: 3 (máx 3; rango 2–3)) | 277 (máx 278; rango 269–278) | 2 (máx 2; rango 2–2) |
| semicolon | 50.4 | E4 | 5 | 723 (máx 783; rango 696–783) | 897 (máx 915; rango 864–915) | **897 (máx 915; rango 864–915)** | 1286 (máx 1309; rango 1249–1309) | 512 (máx 1093; rango 434–1093) | 792 (máx 1075; rango 650–1075) | 1059 (máx 1075; rango 1004–1075) | 7 (máx 9; rango 7–9) (antes de `close()`: 3 (máx 3; rango 2–3)) | 176 (máx 179; rango 172–179) | 2 (máx 2; rango 2–2) |

## Objetivo experimental: reducción del pico conjunto (mediana y máximo individual, ecaf587 → E4)

| Escenario | Abierto | Mediana (MiB) | Reducción de la mediana | Máximo individual (MiB) | Reducción del máximo |
|---|---|---|---|---|---|
| existing-shared | 50.4 | 714 → 879 | **-23.1 %** | 714 → 926 | **-29.7 %** |
| plain | 50.4 | 505 → 454 | **10.1 %** | 505 → 455 | **9.9 %** |
| plain | 100.8 | 861 → 949 | **-10.2 %** | 870 → 965 | **-10.9 %** |
| semicolon | 50.4 | 910 → 897 | **1.4 %** | 967 → 915 | **5.4 %** |

## Bytes escritos (semilla fija: SHA-256 del archivo tras cada guardado, en todas las ejecuciones de ambas versiones)

| Escenario | Abierto | Ejecuciones | SHA distintos por guardado G1…G5 | Entre versiones | SHA de G4 |
|---|---|---|---|---|---|
| existing-shared | 50.4 | 10 | 1 / 1 / 1 / 1 / 1 | **idénticos** | 72c1a1a97127 |
| plain | 50.4 | 10 | 1 / 1 / 1 / 1 / 1 | **idénticos** | 1bc49f7881e5 |
| plain | 100.8 | 8 | 1 / 1 / 1 / 1 / 1 | **idénticos** | c55ca2083210 |
| semicolon | 50.4 | 10 | 1 / 1 / 1 / 1 / 1 | **idénticos** | 35493383a7d4 |

## Validez

| Escenario | Abierto | Versión | Ejecuciones | Recargas | Cierres del renderer | Cambio de renderer | Errores de consola | Guardados adoptados | Interfaz utilizable | Latencia de fotograma tras la ventana (ms) |
|---|---|---|---|---|---|---|---|---|---|---|
| existing-shared | 50.4 | ecaf587 | 5 | 0 | 0 | 0 | 0 | 25 de 25 | 25 de 25 | 5 (máx 11; rango 1–11) |
| existing-shared | 50.4 | E4 | 5 | 0 | 0 | 0 | 0 | 25 de 25 | 25 de 25 | 7 (máx 13; rango 1–13) |
| plain | 50.4 | ecaf587 | 5 | 0 | 0 | 0 | 0 | 25 de 25 | 25 de 25 | 8 (máx 14; rango 1–14) |
| plain | 50.4 | E4 | 5 | 0 | 0 | 0 | 0 | 25 de 25 | 25 de 25 | 4 (máx 14; rango 0–14) |
| plain | 100.8 | ecaf587 | 4 | 0 | 0 | 0 | 0 | 20 de 20 | 20 de 20 | 6 (máx 10; rango 2–10) |
| plain | 100.8 | E4 | 4 | 0 | 0 | 0 | 0 | 20 de 20 | 20 de 20 | 8 (máx 10; rango 4–10) |
| semicolon | 50.4 | ecaf587 | 5 | 0 | 0 | 0 | 0 | 25 de 25 | 25 de 25 | 6 (máx 14; rango 1–14) |
| semicolon | 50.4 | E4 | 5 | 0 | 0 | 0 | 0 | 25 de 25 | 25 de 25 | 8 (máx 13; rango 0–13) |

Omitidas por el límite de seguridad (no se modificó): existing-shared 100 MiB base: estimated peak 2500 MiB > 40% of the free RAM 5105 MiB · existing-shared 100 MiB base: estimated peak 2500 MiB > 40% of the free RAM 5108 MiB · existing-shared 100 MiB base: estimated peak 2500 MiB > 40% of the free RAM 5110 MiB · existing-shared 100 MiB base: estimated peak 2500 MiB > 40% of the free RAM 5115 MiB · existing-shared 100 MiB base: estimated peak 2500 MiB > 40% of the free RAM 5104 MiB · existing-shared 100 MiB fixed: estimated peak 2500 MiB > 40% of the free RAM 5107 MiB · existing-shared 100 MiB fixed: estimated peak 2500 MiB > 40% of the free RAM 5103 MiB · existing-shared 100 MiB fixed: estimated peak 2500 MiB > 40% of the free RAM 5104 MiB · semicolon 100 MiB base: estimated peak 2500 MiB > 40% of the free RAM 5653 MiB · semicolon 100 MiB base: estimated peak 2500 MiB > 40% of the free RAM 5662 MiB · semicolon 100 MiB base: estimated peak 2500 MiB > 40% of the free RAM 5665 MiB · semicolon 100 MiB base: estimated peak 2500 MiB > 40% of the free RAM 5652 MiB · semicolon 100 MiB fixed: estimated peak 2500 MiB > 40% of the free RAM 5656 MiB · semicolon 100 MiB fixed: estimated peak 2500 MiB > 40% of the free RAM 5658 MiB · semicolon 100 MiB fixed: estimated peak 2500 MiB > 40% of the free RAM 5664 MiB · semicolon 100 MiB fixed: estimated peak 2500 MiB > 40% of the free RAM 5654 MiB · semicolon 100 MiB fixed: estimated peak 2500 MiB > 40% of the free RAM 5651 MiB
