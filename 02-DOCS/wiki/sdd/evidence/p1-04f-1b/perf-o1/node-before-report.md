## Node: pico extra por guardado (MiB sobre el RSS al empezar ese guardado) · mediana [min..max]

| Pedido | Abierto | Variante | Guardado 1 | Guardado 2 | Guardado 3 | Guardado 4 | Guardado 5 | RSS pico absoluto (MiB) | ms por guardado (1.º / resto) |
|---|---|---|---|---|---|---|---|---|---|
| 10 | 12.1 | fixed | 45 [44..45] | 113 [113..113] | 111 [111..111] | 128 [128..128] | 97 [97..97] | 323 [322..323] | 136 / 150 |
| 50 | 52.4 | fixed | 195 [191..195] | 432 [328..433] | 367 [367..367] | 629 [629..629] | 367 [367..367] | 943 [942..943] | 533 / 597 |
| 100 | 102.8 | fixed | 392 [385..398] | 617 [617..617] | 617 [616..617] | 1255 [1248..1272] | 742 [735..794] | 1669 [1663..1687] | 1031 / 1161 |

## Node: memoria retenida tras GC (MiB sobre la línea base, tras cada guardado: RSS / heap+arrayBuffers) · mediana

| Pedido | Variante | tras 1 | tras último |
|---|---|---|---|
| 10 | fixed | RSS 33 / vivo 12 | RSS 106 / vivo 8 |
| 50 | fixed | RSS 87 / vivo 48 | RSS 152 / vivo 48 |
| 100 | fixed | RSS 186 / vivo 103 | RSS 187 / vivo 103 |

## Node: reparto por etapa del guardado más caro (mediana de los máximos por etapa, MiB extra sobre el inicio de ese guardado y ms)

- 10 MiB: writeProject 104 MiB / 87 ms → writeUnits 128 MiB / 147 ms
- 50 MiB: writeProject 314 MiB / 347 ms → writeUnits 629 MiB / 585 ms
- 100 MiB: writeProject 514 MiB / 684 ms → writeUnits 1255 MiB / 1136 ms
