## Node: pico extra por guardado (MiB sobre el RSS al empezar ese guardado) · mediana [min..max]

| Pedido | Abierto | Variante | Guardado 1 | Guardado 2 | Guardado 3 | Guardado 4 | Guardado 5 | RSS pico absoluto (MiB) | ms por guardado (1.º / resto) |
|---|---|---|---|---|---|---|---|---|---|
| 10 | 12.1 | fixed | 45 [44..55] | 105 [104..106] | 73 [73..73] | 94 [94..94] | 102 [100..109] | 296 [294..303] | 135 / 136 |
| 50 | 52.4 | fixed | 195 [191..195] | 328 [328..345] | 262 [262..262] | 314 [314..314] | 367 [367..383] | 697 [680..697] | 531 / 557 |
| 100 | 102.8 | fixed | 393 [392..398] | 617 [514..617] | 617 [616..617] | 719 [719..719] | 822 [822..822] | 1237 [1237..1237] | 1039 / 1072 |

## Node: memoria retenida tras GC (MiB sobre la línea base, tras cada guardado: RSS / heap+arrayBuffers) · mediana

| Pedido | Variante | tras 1 | tras último |
|---|---|---|---|
| 10 | fixed | RSS 32 / vivo 12 | RSS 113 / vivo 8 |
| 50 | fixed | RSS 87 / vivo 48 | RSS 169 / vivo 48 |
| 100 | fixed | RSS 187 / vivo 99 | RSS 188 / vivo 99 |

## Node: reparto por etapa del guardado más caro (mediana de los máximos por etapa, MiB extra sobre el inicio de ese guardado y ms)

- 10 MiB: writeProject 65 MiB / 75 ms → writeCatalog 105 MiB / 47 ms
- 50 MiB: writeProject 210 MiB / 288 ms → writeCatalog 367 MiB / 272 ms
- 100 MiB: writeProject 514 MiB / 552 ms → writeCatalog 822 MiB / 526 ms
