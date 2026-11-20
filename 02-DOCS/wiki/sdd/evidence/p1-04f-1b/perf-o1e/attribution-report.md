## Ciclo completo: pico adicional por ejecución (MiB; el peor guardado de cada ejecución), mediana (máximo; rango)

| Escenario | Abierto | Versión | n | Definición de los informes anteriores (clic → sondeo + 200 ms) | Fase de escritura (clic → `close()` en la página) | Fase posterior (3 s, sin GC) | **Conjunto** | Guardados con pico posterior > escritura | RSS absoluto conjunto | Retenida tras GC: RSS extra / heap JS extra |
|---|---|---|---|---|---|---|---|---|---|---|
| plain | 50.4 | antes (8e081e7) | 3 | 632 (máx 666; rango 605–666) | 632 (máx 666; rango 605–666) | 392 (máx 483; rango 383–483) | **632 (máx 666; rango 605–666)** | 6 de 15 | 1110 (máx 1145; rango 1087–1145) | 278 (máx 279; rango 277–279) / 2 (máx 2; rango 2–2) |
| plain | 50.4 | HEAD (O1 corregida) | 3 | 410 (máx 414; rango 383–414) | 410 (máx 414; rango 343–414) | 284 (máx 383; rango 284–383) | **410 (máx 414; rango 383–414)** | 4 de 15 | 889 (máx 890; rango 863–890) | 276 (máx 276; rango 275–276) / 2 (máx 2; rango 2–2) |
| plain | 100.8 | antes (8e081e7) | 3 | 1381 (máx 1613; rango 1328–1613) | 1381 (máx 1613; rango 1311–1613) | 946 (máx 1328; rango 908–1328) | **1381 (máx 1613; rango 1328–1613)** | 6 de 15 | 2062 (máx 2290; rango 2014–2290) | 477 (máx 477; rango 476–477) / 2 (máx 2; rango 2–2) |
| plain | 100.8 | HEAD (O1 corregida) | 3 | 660 (máx 662; rango 598–662) | 660 (máx 662; rango 598–662) | 559 (máx 615; rango 559–615) | **660 (máx 662; rango 598–662)** | 1 de 15 | 1302 (máx 1347; rango 1276–1347) | 479 (máx 479; rango 478–479) / 2 (máx 2; rango 2–2) |

## Por guardado (G1…G5): pico adicional de la fase de escritura / de la fase posterior (MiB), mediana (máximo; rango)

| Escenario | Abierto | Versión | G1 | G2 | G3 | G4 | G5 |
|---|---|---|---|---|---|---|---|
| plain | 50.4 | antes (8e081e7) | 199 (máx 269; rango 197–269) / 260 (máx 260; rango 260–260) | 360 (máx 406; rango 346–406) / 303 (máx 303; rango 302–303) | 252 (máx 303; rango 240–303) / 245 (máx 253; rango 245–253) | 632 (máx 666; rango 605–666) / 354 (máx 483; rango 353–483) | 237 (máx 240; rango 236–240) / 391 (máx 392; rango 383–392) |
| plain | 50.4 | HEAD (O1 corregida) | 199 (máx 219; rango 193–219) / 260 (máx 262; rango 257–262) | 308 (máx 316; rango 284–316) / 270 (máx 270; rango 270–270) | 326 (máx 331; rango 312–331) / 284 (máx 284; rango 271–284) | 410 (máx 414; rango 338–414) / 252 (máx 383; rango 252–383) | 343 (máx 401; rango 330–401) / 253 (máx 253; rango 252–253) |
| plain | 100.8 | antes (8e081e7) | 604 (máx 625; rango 572–625) / 559 (máx 560; rango 559–560) | 604 (máx 715; rango 596–715) / 505 (máx 653; rango 504–653) | 617 (máx 638; rango 584–638) / 504 (máx 702; rango 503–702) | 1381 (máx 1613; rango 1311–1613) / 946 (máx 1328; rango 806–1328) | 619 (máx 671; rango 590–671) / 784 (máx 908; rango 773–908) |
| plain | 100.8 | HEAD (O1 corregida) | 622 (máx 660; rango 577–660) / 559 (máx 559; rango 559–559) | 509 (máx 599; rango 485–599) / 506 (máx 506; rango 506–506) | 534 (máx 615; rango 504–615) / 504 (máx 615; rango 503–615) | 603 (máx 662; rango 594–662) / 504 (máx 504; rango 499–504) | 598 (máx 655; rango 565–655) / 506 (máx 507; rango 506–507) |

## Validez de las ejecuciones

Adoptado = la app quitó su aviso de salida (`beforeunload`) al terminar, o sea, adoptó los bytes y no queda nada pendiente. «Interfaz utilizable» = sin aviso de error de guardado y botón de guardar habilitado al final de la ventana. Estabilización observable = fin de la última tarea larga del hilo principal desde el clic (ventana fija, no el final del render de React).

| Escenario | Abierto | Versión | Ejecuciones | Recargas | Cierres del renderer | Cambio de renderer | Errores de consola | Guardados adoptados | Interfaz utilizable | ms clic → `close()` (en la página) | ms `close()` → lo nota Playwright | Tareas largas tras `close()` (guardados) | ms ocupados en tareas largas tras `close()` | ms `close()` → fin de la última tarea larga | ms `close()` → adoptado | Latencia de fotograma tras la ventana (ms) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| plain | 50.4 | antes (8e081e7) | 3 | 0 | 0 | 0 | 0 | 15 de 15 | 15 de 15 | 529 (máx 901; rango 474–901) | 1249 (máx 1499; rango 1098–1499) | 15 de 15 (más larga 1488 ms) | 1229 (máx 1488; rango 1067–1488) | 1229 (máx 1488; rango 1067–1488) | 1229 (máx 1488; rango 1066–1488) | 7 (máx 11; rango 0–11) |
| plain | 50.4 | HEAD (O1 corregida) | 3 | 0 | 0 | 0 | 0 | 15 de 15 | 15 de 15 | 483 (máx 670; rango 408–670) | 1237 (máx 1481; rango 1028–1481) | 15 de 15 (más larga 1464 ms) | 1225 (máx 1464; rango 1000–1464) | 1225 (máx 1464; rango 1000–1464) | 1225 (máx 1463; rango 999–1463) | 6 (máx 9; rango 0–9) |
| plain | 100.8 | antes (8e081e7) | 3 | 0 | 0 | 0 | 0 | 15 de 15 | 15 de 15 | 933 (máx 1747; rango 887–1747) | 2402 (máx 2843; rango 1920–2843) | 15 de 15 (más larga 2833 ms) | 2393 (máx 2833; rango 1873–2833) | 2393 (máx 2833; rango 1873–2833) | 2393 (máx 2833; rango 1872–2833) | 4 (máx 13; rango 0–13) |
| plain | 100.8 | HEAD (O1 corregida) | 3 | 0 | 0 | 0 | 0 | 15 de 15 | 15 de 15 | 927 (máx 1323; rango 803–1323) | 2434 (máx 2896; rango 2081–2896) | 15 de 15 (más larga 2885 ms) | 2419 (máx 2885; rango 2046–2885) | 2419 (máx 2885; rango 2046–2885) | 2418 (máx 2884; rango 2046–2884) | 7 (máx 13; rango 2–13) |
