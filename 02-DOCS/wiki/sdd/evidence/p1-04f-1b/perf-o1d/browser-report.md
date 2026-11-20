| Escenario | Abierto | Versión | n | G1 | G2 | G3 | **G4** | G5 | **Peor guardado** (por ejecución) | RSS renderer abs. máx. | ms por guardado | Retenida tras GC: RSS / heap JS |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| semicolon | 50.4 | antes (8e081e7) | 3 | 268 (máx 277) | 454 (máx 464) | 860 (máx 862) | 718 (máx 798) | 435 (máx 455) | 860 (máx 862) | 1335 (máx 1336) | 1893 (máx 2007) | 291 (máx 295) / 2 (máx 2) |
| semicolon | 50.4 | O1 corregida | 3 | 260 (máx 260) | 372 (máx 378) | 884 (máx 898) | 455 (máx 455) | 458 (máx 483) | 884 (máx 898) | 1332 (máx 1342) | 1758 (máx 2052) | 287 (máx 288) / 2 (máx 2) |
| semicolon | 100.8 | antes (8e081e7) | 3 | 761 (máx 785) | 718 (máx 828) | 1895 (máx 1915) | 1512 (máx 1513) | 1205 (máx 1208) | 1895 (máx 1915) | 2577 (máx 2595) | 3736 (máx 4082) | 477 (máx 477) / 2 (máx 2) |
| semicolon | 100.8 | O1 corregida | 3 | 762 (máx 762) | 714 (máx 741) | 1713 (máx 1714) | 1086 (máx 1108) | 809 (máx 1208) | 1713 (máx 1714) | 2398 (máx 2400) | 3535 (máx 4277) | 479 (máx 481) / 2 (máx 2) |
