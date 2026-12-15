### Set5 — 2×

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 5 | 32.23 | 0.9118 | 0.1696 | 0 | 1 |
| canvas drawImage ("high") | 5 | 32.80 | 0.9192 | 0.1612 | 1 | 1 |
| ImageMagick Catmull-Rom | 5 | 33.64 | 0.9304 | 0.1287 | 41 | 20 |
| ImageMagick Lanczos | 5 | 34.28 | 0.9364 | 0.1373 | 45 | 20 |
| Mabrig BEFORE, plain | 5 | 34.18 | 0.9352 | 0.1354 | 15 | 2 |
| Mabrig BEFORE, defaults | 5 | 33.65 | 0.9131 | 0.1391 | 17 | 3 |
| Mabrig AFTER, plain | 5 | 33.91 | 0.9336 | 0.1246 | 10 | 4 |
| Mabrig AFTER, defaults | 5 | 33.42 | 0.9124 | 0.1331 | 12 | 6 |
| waifu2x cunet (ncnn) | 5 | 36.96 | 0.9544 | 0.0779 | 1611 | 595 |
| Upscayl standard-4x (ncnn) | 5 | 32.18 | 0.9236 | 0.1131 | 21780 | 2172 |
| Real-ESRGAN x4plus (x2plus at 2x) | 5 | 30.37 | 0.8940 | 0.1107 | 606 | 870 |
| Real-ESRGAN anime 6B | 5 | 28.88 | 0.8803 | 0.1843 | 822 | 1625 |
| DCCI edge-directed (prototype, numpy) | 5 | 33.99 | 0.9326 | 0.1347 | 72 | – |

Best PSNR: **waifu2x cunet (ncnn)** · best SSIM: **waifu2x cunet (ncnn)** · best LPIPS: **waifu2x cunet (ncnn)**

### Set5 — 4×

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 5 | 27.55 | 0.7895 | 0.3508 | 0 | 1 |
| canvas drawImage ("high") | 5 | 27.83 | 0.7962 | 0.3659 | 1 | 1 |
| ImageMagick Catmull-Rom | 5 | 28.42 | 0.8111 | 0.3441 | 43 | 20 |
| ImageMagick Lanczos | 5 | 28.80 | 0.8182 | 0.3492 | 49 | 20 |
| Mabrig BEFORE, plain | 5 | 28.72 | 0.8201 | 0.3334 | 12 | 1 |
| Mabrig BEFORE, defaults | 5 | 28.38 | 0.8031 | 0.3239 | 14 | 2 |
| Mabrig AFTER, plain | 5 | 28.53 | 0.8166 | 0.3083 | 9 | 3 |
| Mabrig AFTER, defaults | 5 | 28.20 | 0.8002 | 0.2988 | 9 | 5 |
| waifu2x cunet (ncnn) | 5 | 31.32 | 0.8826 | 0.1896 | 1981 | 637 |
| Upscayl standard-4x (ncnn) | 5 | 26.52 | 0.8067 | 0.1717 | 8785 | 1602 |
| Real-ESRGAN x4plus (x2plus at 2x) | 5 | 26.62 | 0.8069 | 0.1718 | 921 | 999 |
| Real-ESRGAN anime 6B | 5 | 25.21 | 0.7756 | 0.2442 | 262 | 976 |
| DCCI edge-directed (prototype, numpy) | 5 | 28.56 | 0.8166 | 0.2966 | 74 | – |

Best PSNR: **waifu2x cunet (ncnn)** · best SSIM: **waifu2x cunet (ncnn)** · best LPIPS: **Upscayl standard-4x (ncnn)** — *the distortion and perceptual metrics disagree here.*

### Set14 — 2×

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 14 | 29.23 | 0.8406 | 0.2343 | 1 | 2 |
| canvas drawImage ("high") | 14 | 29.64 | 0.8514 | 0.2271 | 2 | 2 |
| ImageMagick Catmull-Rom | 14 | 30.31 | 0.8699 | 0.1884 | 91 | 20 |
| ImageMagick Lanczos | 14 | 30.76 | 0.8801 | 0.2075 | 106 | 20 |
| Mabrig BEFORE, plain | 14 | 30.67 | 0.8753 | 0.2040 | 30 | 3 |
| Mabrig BEFORE, defaults | 14 | 30.44 | 0.8447 | 0.2103 | 45 | 5 |
| Mabrig AFTER, plain | 14 | 30.39 | 0.8726 | 0.1955 | 24 | 6 |
| Mabrig AFTER, defaults | 14 | 30.21 | 0.8431 | 0.2072 | 33 | 9 |
| waifu2x cunet (ncnn) | 14 | 32.92 | 0.9064 | 0.1283 | 3580 | 838 |
| Upscayl standard-4x (ncnn) | 14 | 29.26 | 0.8548 | 0.1487 | 69161 | 2174 |
| Real-ESRGAN x4plus (x2plus at 2x) | 14 | 28.18 | 0.8114 | 0.1531 | 1768 | 1134 |
| Real-ESRGAN anime 6B | 14 | 27.34 | 0.8120 | 0.2220 | 2948 | 2157 |
| DCCI edge-directed (prototype, numpy) | 14 | 30.44 | 0.8687 | 0.1943 | 219 | – |

Best PSNR: **waifu2x cunet (ncnn)** · best SSIM: **waifu2x cunet (ncnn)** · best LPIPS: **waifu2x cunet (ncnn)**

### Set14 — 4×

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 14 | 25.51 | 0.6820 | 0.4470 | 1 | 2 |
| canvas drawImage ("high") | 14 | 25.68 | 0.6877 | 0.4640 | 3 | 2 |
| ImageMagick Catmull-Rom | 14 | 26.08 | 0.7049 | 0.4411 | 120 | 20 |
| ImageMagick Lanczos | 14 | 26.31 | 0.7130 | 0.4451 | 127 | 20 |
| Mabrig BEFORE, plain | 14 | 26.28 | 0.7112 | 0.4298 | 28 | 2 |
| Mabrig BEFORE, defaults | 14 | 26.09 | 0.6894 | 0.4280 | 39 | 4 |
| Mabrig AFTER, plain | 14 | 26.09 | 0.7071 | 0.4130 | 18 | 4 |
| Mabrig AFTER, defaults | 14 | 25.91 | 0.6860 | 0.4133 | 28 | 7 |
| waifu2x cunet (ncnn) | 14 | 28.02 | 0.7650 | 0.3121 | 4255 | 851 |
| Upscayl standard-4x (ncnn) | 14 | 25.49 | 0.6960 | 0.2377 | 18652 | 1835 |
| Real-ESRGAN x4plus (x2plus at 2x) | 14 | 25.44 | 0.6960 | 0.2369 | 1867 | 1164 |
| Real-ESRGAN anime 6B | 14 | 24.17 | 0.6643 | 0.3156 | 738 | 1135 |
| DCCI edge-directed (prototype, numpy) | 14 | 26.16 | 0.7044 | 0.3906 | 232 | – |

Best PSNR: **waifu2x cunet (ncnn)** · best SSIM: **waifu2x cunet (ncnn)** · best LPIPS: **Real-ESRGAN x4plus (x2plus at 2x)** — *the distortion and perceptual metrics disagree here.*

### BSD100 — 2×

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 100 | 28.67 | 0.8105 | 0.3038 | 1 | 1 |
| canvas drawImage ("high") | 100 | 29.00 | 0.8223 | 0.2979 | 2 | 1 |
| ImageMagick Catmull-Rom | 100 | 29.55 | 0.8435 | 0.2529 | 77 | 20 |
| ImageMagick Lanczos | 100 | 29.91 | 0.8550 | 0.2839 | 82 | 20 |
| Mabrig BEFORE, plain | 100 | 29.79 | 0.8488 | 0.2782 | 20 | 1 |
| Mabrig BEFORE, defaults | 100 | 29.44 | 0.8110 | 0.2801 | 30 | 2 |
| Mabrig AFTER, plain | 100 | 29.61 | 0.8458 | 0.2721 | 14 | 2 |
| Mabrig AFTER, defaults | 100 | 29.30 | 0.8094 | 0.2775 | 21 | 3 |
| Real-ESRGAN x4plus (x2plus at 2x) | 100 | 27.85 | 0.7813 | 0.1935 | 1411 | 1154 |
| Real-ESRGAN anime 6B | 100 | 27.77 | 0.7894 | 0.2409 | 1607 | 1665 |
| DCCI edge-directed (prototype, numpy) | 100 | 29.58 | 0.8399 | 0.2577 | 141 | – |

Best PSNR: **ImageMagick Lanczos** · best SSIM: **ImageMagick Lanczos** · best LPIPS: **Real-ESRGAN x4plus (x2plus at 2x)** — *the distortion and perceptual metrics disagree here.*

Same protocol on the first 10 images only, so the methods that only ran on that subset can be compared like for like:

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 10 | 29.00 | 0.8334 | 0.2823 | 1 | 1 |
| canvas drawImage ("high") | 10 | 29.31 | 0.8445 | 0.2762 | 2 | 1 |
| ImageMagick Catmull-Rom | 10 | 29.85 | 0.8642 | 0.2322 | 77 | 20 |
| ImageMagick Lanczos | 10 | 30.20 | 0.8752 | 0.2584 | 82 | 20 |
| Mabrig BEFORE, plain | 10 | 30.07 | 0.8691 | 0.2539 | 20 | 1 |
| Mabrig BEFORE, defaults | 10 | 29.68 | 0.8328 | 0.2560 | 30 | 2 |
| Mabrig AFTER, plain | 10 | 29.92 | 0.8667 | 0.2495 | 14 | 2 |
| Mabrig AFTER, defaults | 10 | 29.58 | 0.8317 | 0.2545 | 21 | 3 |
| waifu2x cunet (ncnn) | 10 | 31.50 | 0.8955 | 0.1831 | 2398 | 437 |
| Upscayl standard-4x (ncnn) | 10 | 29.12 | 0.8451 | 0.1750 | 41436 | 1984 |
| Real-ESRGAN x4plus (x2plus at 2x) | 10 | 28.09 | 0.8042 | 0.1820 | 1411 | 1154 |
| Real-ESRGAN anime 6B | 10 | 28.10 | 0.8146 | 0.2294 | 1607 | 1665 |
| DCCI edge-directed (prototype, numpy) | 10 | 29.87 | 0.8607 | 0.2340 | 141 | – |

Best PSNR: **waifu2x cunet (ncnn)** · best SSIM: **waifu2x cunet (ncnn)** · best LPIPS: **Upscayl standard-4x (ncnn)** — *the distortion and perceptual metrics disagree here.*

### BSD100 — 4×

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 100 | 25.54 | 0.6469 | 0.5353 | 1 | 1 |
| canvas drawImage ("high") | 100 | 25.66 | 0.6518 | 0.5558 | 2 | 1 |
| ImageMagick Catmull-Rom | 100 | 25.96 | 0.6681 | 0.5293 | 80 | 20 |
| ImageMagick Lanczos | 100 | 26.12 | 0.6759 | 0.5373 | 90 | 20 |
| Mabrig BEFORE, plain | 100 | 26.08 | 0.6730 | 0.5222 | 17 | 1 |
| Mabrig BEFORE, defaults | 100 | 25.83 | 0.6462 | 0.5220 | 25 | 1 |
| Mabrig AFTER, plain | 100 | 25.98 | 0.6697 | 0.5111 | 12 | 2 |
| Mabrig AFTER, defaults | 100 | 25.74 | 0.6438 | 0.5113 | 19 | 3 |
| Real-ESRGAN x4plus (x2plus at 2x) | 100 | 25.11 | 0.6534 | 0.2840 | 1474 | 1167 |
| Real-ESRGAN anime 6B | 100 | 24.74 | 0.6371 | 0.3725 | 508 | 1213 |
| DCCI edge-directed (prototype, numpy) | 100 | 25.93 | 0.6637 | 0.4794 | 153 | – |

Best PSNR: **ImageMagick Lanczos** · best SSIM: **ImageMagick Lanczos** · best LPIPS: **Real-ESRGAN x4plus (x2plus at 2x)** — *the distortion and perceptual metrics disagree here.*

Same protocol on the first 10 images only, so the methods that only ran on that subset can be compared like for like:

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 10 | 25.86 | 0.6771 | 0.5066 | 1 | 1 |
| canvas drawImage ("high") | 10 | 25.98 | 0.6823 | 0.5239 | 2 | 1 |
| ImageMagick Catmull-Rom | 10 | 26.28 | 0.6984 | 0.4989 | 80 | 20 |
| ImageMagick Lanczos | 10 | 26.44 | 0.7067 | 0.5046 | 90 | 20 |
| Mabrig BEFORE, plain | 10 | 26.39 | 0.7030 | 0.4914 | 17 | 1 |
| Mabrig BEFORE, defaults | 10 | 26.12 | 0.6743 | 0.4907 | 25 | 1 |
| Mabrig AFTER, plain | 10 | 26.31 | 0.7004 | 0.4833 | 12 | 2 |
| Mabrig AFTER, defaults | 10 | 26.05 | 0.6727 | 0.4831 | 19 | 3 |
| waifu2x cunet (ncnn) | 10 | 27.29 | 0.7393 | 0.3925 | 2870 | 440 |
| Upscayl standard-4x (ncnn) | 10 | 25.52 | 0.6816 | 0.2821 | 12641 | 1437 |
| Real-ESRGAN x4plus (x2plus at 2x) | 10 | 25.54 | 0.6827 | 0.2812 | 1474 | 1167 |
| Real-ESRGAN anime 6B | 10 | 25.10 | 0.6659 | 0.3644 | 508 | 1213 |
| DCCI edge-directed (prototype, numpy) | 10 | 26.25 | 0.6939 | 0.4506 | 153 | – |

Best PSNR: **waifu2x cunet (ncnn)** · best SSIM: **waifu2x cunet (ncnn)** · best LPIPS: **Real-ESRGAN x4plus (x2plus at 2x)** — *the distortion and perceptual metrics disagree here.*

### Urban100 — 2×

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 100 | 25.96 | 0.8089 | 0.2486 | 3 | 6 |
| canvas drawImage ("high") | 100 | 26.29 | 0.8204 | 0.2437 | 7 | 6 |
| ImageMagick Catmull-Rom | 100 | 26.87 | 0.8405 | 0.2077 | 298 | 27 |
| ImageMagick Lanczos | 100 | 27.25 | 0.8505 | 0.2337 | 333 | 27 |
| Mabrig BEFORE, plain | 100 | 27.17 | 0.8472 | 0.2269 | 88 | 8 |
| Mabrig BEFORE, defaults | 100 | 27.24 | 0.8302 | 0.2146 | 144 | 14 |
| Mabrig AFTER, plain | 100 | 26.89 | 0.8427 | 0.2154 | 60 | 18 |
| Mabrig AFTER, defaults | 100 | 27.00 | 0.8269 | 0.2104 | 100 | 27 |
| Real-ESRGAN x4plus (x2plus at 2x) | 100 | 25.71 | 0.8075 | 0.1378 | 5884 | 2148 |
| Real-ESRGAN anime 6B | 100 | 25.99 | 0.8349 | 0.1577 | 10677 | 5215 |
| DCCI edge-directed (prototype, numpy) | 100 | 27.23 | 0.8481 | 0.2057 | 701 | – |

Best PSNR: **ImageMagick Lanczos** · best SSIM: **ImageMagick Lanczos** · best LPIPS: **Real-ESRGAN x4plus (x2plus at 2x)** — *the distortion and perceptual metrics disagree here.*

Same protocol on the first 10 images only, so the methods that only ran on that subset can be compared like for like:

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 10 | 26.50 | 0.8238 | 0.2397 | 3 | 6 |
| canvas drawImage ("high") | 10 | 26.84 | 0.8351 | 0.2337 | 7 | 6 |
| ImageMagick Catmull-Rom | 10 | 27.43 | 0.8545 | 0.1985 | 298 | 27 |
| ImageMagick Lanczos | 10 | 27.83 | 0.8644 | 0.2213 | 333 | 27 |
| Mabrig BEFORE, plain | 10 | 27.73 | 0.8610 | 0.2152 | 88 | 8 |
| Mabrig BEFORE, defaults | 10 | 27.79 | 0.8434 | 0.2054 | 144 | 14 |
| Mabrig AFTER, plain | 10 | 27.47 | 0.8573 | 0.2020 | 60 | 18 |
| Mabrig AFTER, defaults | 10 | 27.55 | 0.8405 | 0.1995 | 100 | 27 |
| waifu2x cunet (ncnn) | 10 | 31.71 | 0.9234 | 0.0824 | 9198 | 1162 |
| Upscayl standard-4x (ncnn) | 10 | 27.75 | 0.8679 | 0.1204 | 184490 | 2164 |
| Real-ESRGAN x4plus (x2plus at 2x) | 10 | 26.39 | 0.8208 | 0.1411 | 5884 | 2148 |
| Real-ESRGAN anime 6B | 10 | 26.43 | 0.8438 | 0.1531 | 10677 | 5215 |
| DCCI edge-directed (prototype, numpy) | 10 | 27.84 | 0.8630 | 0.1948 | 701 | – |

Best PSNR: **waifu2x cunet (ncnn)** · best SSIM: **waifu2x cunet (ncnn)** · best LPIPS: **waifu2x cunet (ncnn)**

### Urban100 — 4×

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 100 | 22.68 | 0.6354 | 0.4793 | 3 | 5 |
| canvas drawImage ("high") | 100 | 22.81 | 0.6407 | 0.4986 | 7 | 5 |
| ImageMagick Catmull-Rom | 100 | 23.14 | 0.6581 | 0.4751 | 302 | 23 |
| ImageMagick Lanczos | 100 | 23.32 | 0.6654 | 0.4744 | 325 | 23 |
| Mabrig BEFORE, plain | 100 | 23.28 | 0.6654 | 0.4592 | 74 | 6 |
| Mabrig BEFORE, defaults | 100 | 23.19 | 0.6522 | 0.4572 | 119 | 11 |
| Mabrig AFTER, plain | 100 | 23.14 | 0.6603 | 0.4413 | 48 | 13 |
| Mabrig AFTER, defaults | 100 | 23.05 | 0.6478 | 0.4409 | 81 | 22 |
| Real-ESRGAN x4plus (x2plus at 2x) | 100 | 22.67 | 0.6854 | 0.2144 | 6118 | 2226 |
| Real-ESRGAN anime 6B | 100 | 22.14 | 0.6680 | 0.2735 | 2004 | 2295 |
| DCCI edge-directed (prototype, numpy) | 100 | 23.29 | 0.6655 | 0.4211 | 723 | – |

Best PSNR: **ImageMagick Lanczos** · best SSIM: **Real-ESRGAN x4plus (x2plus at 2x)** · best LPIPS: **Real-ESRGAN x4plus (x2plus at 2x)** — *the distortion and perceptual metrics disagree here.*

Same protocol on the first 10 images only, so the methods that only ran on that subset can be compared like for like:

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 10 | 23.19 | 0.6565 | 0.4809 | 3 | 5 |
| canvas drawImage ("high") | 10 | 23.32 | 0.6626 | 0.4970 | 7 | 5 |
| ImageMagick Catmull-Rom | 10 | 23.66 | 0.6809 | 0.4726 | 302 | 23 |
| ImageMagick Lanczos | 10 | 23.85 | 0.6896 | 0.4695 | 325 | 23 |
| Mabrig BEFORE, plain | 10 | 23.80 | 0.6887 | 0.4555 | 74 | 6 |
| Mabrig BEFORE, defaults | 10 | 23.71 | 0.6756 | 0.4541 | 119 | 11 |
| Mabrig AFTER, plain | 10 | 23.65 | 0.6832 | 0.4365 | 48 | 13 |
| Mabrig AFTER, defaults | 10 | 23.55 | 0.6705 | 0.4369 | 81 | 22 |
| waifu2x cunet (ncnn) | 10 | 25.90 | 0.7839 | 0.2489 | 11889 | 1346 |
| Upscayl standard-4x (ncnn) | 10 | 23.01 | 0.6951 | 0.2223 | 49835 | 2171 |
| Real-ESRGAN x4plus (x2plus at 2x) | 10 | 23.00 | 0.6945 | 0.2221 | 6118 | 2226 |
| Real-ESRGAN anime 6B | 10 | 22.37 | 0.6794 | 0.2666 | 2004 | 2295 |
| DCCI edge-directed (prototype, numpy) | 10 | 23.82 | 0.6889 | 0.4129 | 723 | – |

Best PSNR: **waifu2x cunet (ncnn)** · best SSIM: **waifu2x cunet (ncnn)** · best LPIPS: **Real-ESRGAN x4plus (x2plus at 2x)** — *the distortion and perceptual metrics disagree here.*

### DIV2K valid — 2×

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 100 | 31.32 | 0.8814 | 0.2272 | 13 | 20 |
| canvas drawImage ("high") | 100 | 31.74 | 0.8897 | 0.2210 | 27 | 20 |
| ImageMagick Catmull-Rom | 100 | 32.40 | 0.9038 | 0.1851 | 1178 | 66 |
| ImageMagick Lanczos | 100 | 32.87 | 0.9115 | 0.2063 | 1288 | 66 |
| Mabrig BEFORE, plain | 100 | 32.75 | 0.9079 | 0.2016 | 321 | 28 |
| Mabrig BEFORE, defaults | 100 | 32.27 | 0.8817 | 0.2177 | 529 | 48 |
| Mabrig AFTER, plain | 100 | 32.50 | 0.9052 | 0.1962 | 214 | 60 |
| Mabrig AFTER, defaults | 100 | 32.07 | 0.8801 | 0.2168 | 362 | 91 |

Best PSNR: **ImageMagick Lanczos** · best SSIM: **ImageMagick Lanczos** · best LPIPS: **ImageMagick Catmull-Rom** — *the distortion and perceptual metrics disagree here.*

Same protocol on the first 10 images only, so the methods that only ran on that subset can be compared like for like:

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 10 | 32.40 | 0.8848 | 0.2113 | 13 | 20 |
| canvas drawImage ("high") | 10 | 32.89 | 0.8935 | 0.2045 | 27 | 20 |
| ImageMagick Catmull-Rom | 10 | 33.64 | 0.9081 | 0.1690 | 1178 | 66 |
| ImageMagick Lanczos | 10 | 34.21 | 0.9163 | 0.1885 | 1288 | 66 |
| Mabrig BEFORE, plain | 10 | 34.04 | 0.9118 | 0.1847 | 321 | 28 |
| Mabrig BEFORE, defaults | 10 | 33.16 | 0.8813 | 0.2107 | 529 | 48 |
| Mabrig AFTER, plain | 10 | 33.83 | 0.9096 | 0.1811 | 214 | 60 |
| Mabrig AFTER, defaults | 10 | 33.02 | 0.8804 | 0.2113 | 362 | 91 |
| Real-ESRGAN x4plus (x2plus at 2x) | 10 | 30.38 | 0.8491 | 0.1457 | 31639 | 3456 |
| Real-ESRGAN anime 6B | 10 | 28.31 | 0.8366 | 0.2452 | 41505 | 11172 |
| DCCI edge-directed (prototype, numpy) | 10 | 33.81 | 0.9064 | 0.1757 | 3123 | – |

Best PSNR: **ImageMagick Lanczos** · best SSIM: **ImageMagick Lanczos** · best LPIPS: **Real-ESRGAN x4plus (x2plus at 2x)** — *the distortion and perceptual metrics disagree here.*

### DIV2K valid — 4×

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 100 | 27.52 | 0.7565 | 0.4169 | 13 | 17 |
| canvas drawImage ("high") | 100 | 27.70 | 0.7611 | 0.4327 | 27 | 17 |
| ImageMagick Catmull-Rom | 100 | 28.09 | 0.7744 | 0.4093 | 1150 | 52 |
| ImageMagick Lanczos | 100 | 28.33 | 0.7808 | 0.4147 | 1219 | 52 |
| Mabrig BEFORE, plain | 100 | 28.27 | 0.7790 | 0.4030 | 271 | 21 |
| Mabrig BEFORE, defaults | 100 | 27.97 | 0.7584 | 0.4105 | 454 | 38 |
| Mabrig AFTER, plain | 100 | 28.13 | 0.7755 | 0.3919 | 176 | 43 |
| Mabrig AFTER, defaults | 100 | 27.84 | 0.7558 | 0.4007 | 321 | 74 |

Best PSNR: **ImageMagick Lanczos** · best SSIM: **ImageMagick Lanczos** · best LPIPS: **Mabrig AFTER, plain** — *the distortion and perceptual metrics disagree here.*

Same protocol on the first 10 images only, so the methods that only ran on that subset can be compared like for like:

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 10 | 28.33 | 0.7594 | 0.4031 | 13 | 17 |
| canvas drawImage ("high") | 10 | 28.52 | 0.7642 | 0.4164 | 27 | 17 |
| ImageMagick Catmull-Rom | 10 | 28.94 | 0.7784 | 0.3922 | 1150 | 52 |
| ImageMagick Lanczos | 10 | 29.19 | 0.7860 | 0.3968 | 1219 | 52 |
| Mabrig BEFORE, plain | 10 | 29.12 | 0.7825 | 0.3854 | 271 | 21 |
| Mabrig BEFORE, defaults | 10 | 28.67 | 0.7555 | 0.4018 | 454 | 38 |
| Mabrig AFTER, plain | 10 | 29.01 | 0.7804 | 0.3782 | 176 | 43 |
| Mabrig AFTER, defaults | 10 | 28.58 | 0.7543 | 0.3954 | 321 | 74 |
| Real-ESRGAN x4plus (x2plus at 2x) | 10 | 26.88 | 0.7382 | 0.2273 | 32232 | 3574 |
| Real-ESRGAN anime 6B | 10 | 25.83 | 0.7151 | 0.3383 | 10521 | 3568 |
| DCCI edge-directed (prototype, numpy) | 10 | 28.96 | 0.7748 | 0.3565 | 3221 | – |

Best PSNR: **ImageMagick Lanczos** · best SSIM: **ImageMagick Lanczos** · best LPIPS: **Real-ESRGAN x4plus (x2plus at 2x)** — *the distortion and perceptual metrics disagree here.*

### GIF 256 colours, dithered — 2×

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 20 | 28.67 | 0.8550 | 0.2409 | 5 | 4 |
| canvas drawImage ("high") | 20 | 29.00 | 0.8634 | 0.2406 | 9 | 4 |
| ImageMagick Catmull-Rom | 20 | 29.52 | 0.8754 | 0.2134 | 530 | 23 |
| ImageMagick Lanczos | 20 | 29.85 | 0.8810 | 0.2515 | 531 | 23 |
| Mabrig BEFORE, plain | 20 | 29.77 | 0.8797 | 0.2392 | 104 | 6 |
| Mabrig BEFORE, defaults | 20 | 29.68 | 0.8651 | 0.2164 | 171 | 11 |
| Mabrig AFTER, plain | 20 | 29.49 | 0.8752 | 0.2323 | 69 | 13 |
| Mabrig AFTER, defaults | 20 | 29.44 | 0.8618 | 0.2143 | 137 | 20 |
| Real-ESRGAN x4plus (x2plus at 2x) | 20 | 28.00 | 0.8464 | 0.1330 | 8924 | 1943 |
| Real-ESRGAN anime 6B | 20 | 27.69 | 0.8571 | 0.1701 | 12245 | 4339 |
| DCCI edge-directed (prototype, numpy) | 20 | 29.64 | 0.8765 | 0.2110 | 874 | – |

Best PSNR: **ImageMagick Lanczos** · best SSIM: **ImageMagick Lanczos** · best LPIPS: **Real-ESRGAN x4plus (x2plus at 2x)** — *the distortion and perceptual metrics disagree here.*

Same protocol on the first 10 images only, so the methods that only ran on that subset can be compared like for like:

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 10 | 29.81 | 0.8707 | 0.2283 | 5 | 4 |
| canvas drawImage ("high") | 10 | 30.15 | 0.8783 | 0.2300 | 9 | 4 |
| ImageMagick Catmull-Rom | 10 | 30.66 | 0.8883 | 0.2075 | 530 | 23 |
| ImageMagick Lanczos | 10 | 30.98 | 0.8930 | 0.2496 | 531 | 23 |
| Mabrig BEFORE, plain | 10 | 30.89 | 0.8921 | 0.2349 | 104 | 6 |
| Mabrig BEFORE, defaults | 10 | 30.72 | 0.8774 | 0.2007 | 171 | 11 |
| Mabrig AFTER, plain | 10 | 30.69 | 0.8898 | 0.2264 | 69 | 13 |
| Mabrig AFTER, defaults | 10 | 30.55 | 0.8759 | 0.1957 | 137 | 20 |
| waifu2x cunet (ncnn) | 10 | 32.12 | 0.9073 | 0.1677 | 11555 | 1104 |
| Upscayl standard-4x (ncnn) | 10 | 29.81 | 0.8892 | 0.1224 | 226935 | 2163 |
| Real-ESRGAN x4plus (x2plus at 2x) | 10 | 28.72 | 0.8552 | 0.1286 | 8924 | 1943 |
| Real-ESRGAN anime 6B | 10 | 27.90 | 0.8585 | 0.1692 | 12245 | 4339 |
| DCCI edge-directed (prototype, numpy) | 10 | 30.70 | 0.8870 | 0.2035 | 874 | – |

Best PSNR: **waifu2x cunet (ncnn)** · best SSIM: **waifu2x cunet (ncnn)** · best LPIPS: **Upscayl standard-4x (ncnn)** — *the distortion and perceptual metrics disagree here.*

### GIF 256 colours, dithered — 4×

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 20 | 25.13 | 0.7073 | 0.4502 | 5 | 4 |
| canvas drawImage ("high") | 20 | 25.27 | 0.7124 | 0.4766 | 9 | 4 |
| ImageMagick Catmull-Rom | 20 | 25.61 | 0.7260 | 0.4615 | 503 | 20 |
| ImageMagick Lanczos | 20 | 25.81 | 0.7321 | 0.4754 | 556 | 20 |
| Mabrig BEFORE, plain | 20 | 25.75 | 0.7317 | 0.4562 | 89 | 5 |
| Mabrig BEFORE, defaults | 20 | 25.59 | 0.7177 | 0.4337 | 142 | 8 |
| Mabrig AFTER, plain | 20 | 25.61 | 0.7269 | 0.4421 | 57 | 9 |
| Mabrig AFTER, defaults | 20 | 25.46 | 0.7139 | 0.4201 | 121 | 16 |
| Real-ESRGAN x4plus (x2plus at 2x) | 20 | 24.81 | 0.7308 | 0.2156 | 8262 | 1917 |
| Real-ESRGAN anime 6B | 20 | 24.01 | 0.7125 | 0.2766 | 2476 | 1962 |
| DCCI edge-directed (prototype, numpy) | 20 | 25.64 | 0.7269 | 0.4027 | 959 | – |

Best PSNR: **ImageMagick Lanczos** · best SSIM: **ImageMagick Lanczos** · best LPIPS: **Real-ESRGAN x4plus (x2plus at 2x)** — *the distortion and perceptual metrics disagree here.*

Same protocol on the first 10 images only, so the methods that only ran on that subset can be compared like for like:

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 10 | 26.10 | 0.7281 | 0.4342 | 5 | 4 |
| canvas drawImage ("high") | 10 | 26.26 | 0.7332 | 0.4621 | 9 | 4 |
| ImageMagick Catmull-Rom | 10 | 26.60 | 0.7457 | 0.4505 | 503 | 20 |
| ImageMagick Lanczos | 10 | 26.79 | 0.7514 | 0.4676 | 556 | 20 |
| Mabrig BEFORE, plain | 10 | 26.73 | 0.7503 | 0.4472 | 89 | 5 |
| Mabrig BEFORE, defaults | 10 | 26.52 | 0.7346 | 0.4138 | 142 | 8 |
| Mabrig AFTER, plain | 10 | 26.61 | 0.7470 | 0.4339 | 57 | 9 |
| Mabrig AFTER, defaults | 10 | 26.41 | 0.7321 | 0.4001 | 121 | 16 |
| waifu2x cunet (ncnn) | 10 | 27.67 | 0.7839 | 0.3388 | 14050 | 1220 |
| Upscayl standard-4x (ncnn) | 10 | 25.43 | 0.7343 | 0.2144 | 56177 | 2069 |
| Real-ESRGAN x4plus (x2plus at 2x) | 10 | 25.44 | 0.7344 | 0.2143 | 8262 | 1917 |
| Real-ESRGAN anime 6B | 10 | 24.35 | 0.7111 | 0.2747 | 2476 | 1962 |
| DCCI edge-directed (prototype, numpy) | 10 | 26.58 | 0.7428 | 0.3906 | 959 | – |

Best PSNR: **waifu2x cunet (ncnn)** · best SSIM: **waifu2x cunet (ncnn)** · best LPIPS: **Real-ESRGAN x4plus (x2plus at 2x)** — *the distortion and perceptual metrics disagree here.*

### GIF 256 colours, no dither — 2×

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 20 | 28.73 | 0.8578 | 0.2448 | 5 | 4 |
| canvas drawImage ("high") | 20 | 29.07 | 0.8669 | 0.2424 | 9 | 4 |
| ImageMagick Catmull-Rom | 20 | 29.64 | 0.8811 | 0.2091 | 466 | 23 |
| ImageMagick Lanczos | 20 | 30.00 | 0.8883 | 0.2435 | 533 | 23 |
| Mabrig BEFORE, plain | 20 | 29.91 | 0.8859 | 0.2317 | 106 | 6 |
| Mabrig BEFORE, defaults | 20 | 29.78 | 0.8673 | 0.2196 | 165 | 11 |
| Mabrig AFTER, plain | 20 | 29.62 | 0.8814 | 0.2244 | 70 | 13 |
| Mabrig AFTER, defaults | 20 | 29.53 | 0.8639 | 0.2175 | 149 | 20 |
| Real-ESRGAN x4plus (x2plus at 2x) | 20 | 27.94 | 0.8458 | 0.1345 | 8088 | 1899 |
| Real-ESRGAN anime 6B | 20 | 27.68 | 0.8583 | 0.1703 | 12244 | 4339 |
| DCCI edge-directed (prototype, numpy) | 20 | 29.77 | 0.8826 | 0.2102 | 852 | – |

Best PSNR: **ImageMagick Lanczos** · best SSIM: **ImageMagick Lanczos** · best LPIPS: **Real-ESRGAN x4plus (x2plus at 2x)** — *the distortion and perceptual metrics disagree here.*

Same protocol on the first 10 images only, so the methods that only ran on that subset can be compared like for like:

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 10 | 29.89 | 0.8741 | 0.2319 | 5 | 4 |
| canvas drawImage ("high") | 10 | 30.26 | 0.8826 | 0.2306 | 9 | 4 |
| ImageMagick Catmull-Rom | 10 | 30.82 | 0.8954 | 0.1993 | 466 | 23 |
| ImageMagick Lanczos | 10 | 31.20 | 0.9021 | 0.2371 | 533 | 23 |
| Mabrig BEFORE, plain | 10 | 31.09 | 0.8999 | 0.2226 | 106 | 6 |
| Mabrig BEFORE, defaults | 10 | 30.86 | 0.8804 | 0.2030 | 165 | 11 |
| Mabrig AFTER, plain | 10 | 30.88 | 0.8975 | 0.2139 | 70 | 13 |
| Mabrig AFTER, defaults | 10 | 30.69 | 0.8788 | 0.1983 | 149 | 20 |
| waifu2x cunet (ncnn) | 10 | 32.71 | 0.9232 | 0.1422 | 11314 | 1089 |
| Upscayl standard-4x (ncnn) | 10 | 29.82 | 0.8920 | 0.1194 | 222153 | 2165 |
| Real-ESRGAN x4plus (x2plus at 2x) | 10 | 28.63 | 0.8539 | 0.1307 | 8088 | 1899 |
| Real-ESRGAN anime 6B | 10 | 27.90 | 0.8599 | 0.1693 | 12244 | 4339 |
| DCCI edge-directed (prototype, numpy) | 10 | 30.88 | 0.8946 | 0.1999 | 852 | – |

Best PSNR: **waifu2x cunet (ncnn)** · best SSIM: **waifu2x cunet (ncnn)** · best LPIPS: **Upscayl standard-4x (ncnn)** — *the distortion and perceptual metrics disagree here.*

### GIF 256 colours, no dither — 4×

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 20 | 25.15 | 0.7092 | 0.4495 | 5 | 4 |
| canvas drawImage ("high") | 20 | 25.30 | 0.7145 | 0.4738 | 9 | 4 |
| ImageMagick Catmull-Rom | 20 | 25.65 | 0.7294 | 0.4538 | 461 | 20 |
| ImageMagick Lanczos | 20 | 25.85 | 0.7362 | 0.4638 | 519 | 20 |
| Mabrig BEFORE, plain | 20 | 25.79 | 0.7354 | 0.4452 | 87 | 5 |
| Mabrig BEFORE, defaults | 20 | 25.61 | 0.7189 | 0.4347 | 143 | 8 |
| Mabrig AFTER, plain | 20 | 25.65 | 0.7305 | 0.4312 | 57 | 9 |
| Mabrig AFTER, defaults | 20 | 25.49 | 0.7151 | 0.4211 | 106 | 16 |
| Real-ESRGAN x4plus (x2plus at 2x) | 20 | 24.78 | 0.7316 | 0.2136 | 9068 | 1917 |
| Real-ESRGAN anime 6B | 20 | 23.99 | 0.7127 | 0.2769 | 2505 | 1962 |
| DCCI edge-directed (prototype, numpy) | 20 | 25.68 | 0.7302 | 0.3994 | 957 | – |

Best PSNR: **ImageMagick Lanczos** · best SSIM: **ImageMagick Lanczos** · best LPIPS: **Real-ESRGAN x4plus (x2plus at 2x)** — *the distortion and perceptual metrics disagree here.*

Same protocol on the first 10 images only, so the methods that only ran on that subset can be compared like for like:

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 10 | 26.14 | 0.7306 | 0.4317 | 5 | 4 |
| canvas drawImage ("high") | 10 | 26.29 | 0.7358 | 0.4573 | 9 | 4 |
| ImageMagick Catmull-Rom | 10 | 26.66 | 0.7499 | 0.4392 | 461 | 20 |
| ImageMagick Lanczos | 10 | 26.86 | 0.7566 | 0.4515 | 519 | 20 |
| Mabrig BEFORE, plain | 10 | 26.79 | 0.7549 | 0.4317 | 87 | 5 |
| Mabrig BEFORE, defaults | 10 | 26.56 | 0.7363 | 0.4137 | 143 | 8 |
| Mabrig AFTER, plain | 10 | 26.67 | 0.7516 | 0.4183 | 57 | 9 |
| Mabrig AFTER, defaults | 10 | 26.45 | 0.7338 | 0.4002 | 106 | 16 |
| waifu2x cunet (ncnn) | 10 | 27.89 | 0.7959 | 0.3177 | 14158 | 1219 |
| Upscayl standard-4x (ncnn) | 10 | 25.39 | 0.7354 | 0.2126 | 56368 | 2070 |
| Real-ESRGAN x4plus (x2plus at 2x) | 10 | 25.41 | 0.7358 | 0.2124 | 9068 | 1917 |
| Real-ESRGAN anime 6B | 10 | 24.32 | 0.7112 | 0.2750 | 2505 | 1962 |
| DCCI edge-directed (prototype, numpy) | 10 | 26.63 | 0.7471 | 0.3849 | 957 | – |

Best PSNR: **waifu2x cunet (ncnn)** · best SSIM: **waifu2x cunet (ncnn)** · best LPIPS: **Real-ESRGAN x4plus (x2plus at 2x)** — *the distortion and perceptual metrics disagree here.*

### JPEG quality 20 — 2×

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 20 | 26.59 | 0.7579 | 0.4492 | 4 | 4 |
| canvas drawImage ("high") | 20 | 26.66 | 0.7591 | 0.4487 | 9 | 4 |
| ImageMagick Catmull-Rom | 20 | 26.68 | 0.7583 | 0.4277 | 264 | 23 |
| ImageMagick Lanczos | 20 | 26.68 | 0.7570 | 0.4506 | 293 | 23 |
| Mabrig BEFORE, plain | 20 | 26.72 | 0.7593 | 0.4449 | 111 | 6 |
| Mabrig BEFORE, defaults | 20 | 26.86 | 0.7688 | 0.4128 | 167 | 11 |
| Mabrig AFTER, plain | 20 | 26.66 | 0.7576 | 0.4393 | 71 | 13 |
| Mabrig AFTER, defaults | 20 | 26.81 | 0.7675 | 0.4103 | 125 | 20 |
| Real-ESRGAN x4plus (x2plus at 2x) | 20 | 25.82 | 0.7638 | 0.2067 | 8045 | 1899 |
| Real-ESRGAN anime 6B | 20 | 24.79 | 0.7561 | 0.2803 | 12429 | 4339 |
| DCCI edge-directed (prototype, numpy) | 20 | 26.76 | 0.7610 | 0.4117 | 802 | – |

Best PSNR: **Mabrig BEFORE, defaults** · best SSIM: **Mabrig BEFORE, defaults** · best LPIPS: **Real-ESRGAN x4plus (x2plus at 2x)** — *the distortion and perceptual metrics disagree here.*

Same protocol on the first 10 images only, so the methods that only ran on that subset can be compared like for like:

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 10 | 27.51 | 0.7745 | 0.4404 | 4 | 4 |
| canvas drawImage ("high") | 10 | 27.57 | 0.7756 | 0.4405 | 9 | 4 |
| ImageMagick Catmull-Rom | 10 | 27.56 | 0.7745 | 0.4208 | 264 | 23 |
| ImageMagick Lanczos | 10 | 27.54 | 0.7732 | 0.4442 | 293 | 23 |
| Mabrig BEFORE, plain | 10 | 27.60 | 0.7753 | 0.4366 | 111 | 6 |
| Mabrig BEFORE, defaults | 10 | 27.72 | 0.7822 | 0.4004 | 167 | 11 |
| Mabrig AFTER, plain | 10 | 27.56 | 0.7747 | 0.4318 | 71 | 13 |
| Mabrig AFTER, defaults | 10 | 27.68 | 0.7818 | 0.3985 | 125 | 20 |
| waifu2x cunet (ncnn) | 10 | 27.60 | 0.7790 | 0.3776 | 11376 | 1069 |
| Upscayl standard-4x (ncnn) | 10 | 26.26 | 0.7693 | 0.2331 | 220760 | 2160 |
| Real-ESRGAN x4plus (x2plus at 2x) | 10 | 26.32 | 0.7631 | 0.2053 | 8045 | 1899 |
| Real-ESRGAN anime 6B | 10 | 25.00 | 0.7501 | 0.2814 | 12429 | 4339 |
| DCCI edge-directed (prototype, numpy) | 10 | 27.63 | 0.7765 | 0.4048 | 802 | – |

Best PSNR: **Mabrig BEFORE, defaults** · best SSIM: **Mabrig BEFORE, defaults** · best LPIPS: **Real-ESRGAN x4plus (x2plus at 2x)** — *the distortion and perceptual metrics disagree here.*

### JPEG quality 20 — 4×

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 20 | 23.67 | 0.6213 | 0.6983 | 4 | 4 |
| canvas drawImage ("high") | 20 | 23.71 | 0.6230 | 0.7064 | 9 | 4 |
| ImageMagick Catmull-Rom | 20 | 23.72 | 0.6216 | 0.6959 | 323 | 20 |
| ImageMagick Lanczos | 20 | 23.72 | 0.6208 | 0.7007 | 339 | 20 |
| Mabrig BEFORE, plain | 20 | 23.75 | 0.6229 | 0.6874 | 87 | 5 |
| Mabrig BEFORE, defaults | 20 | 23.82 | 0.6313 | 0.6513 | 141 | 8 |
| Mabrig AFTER, plain | 20 | 23.71 | 0.6214 | 0.6738 | 58 | 9 |
| Mabrig AFTER, defaults | 20 | 23.78 | 0.6298 | 0.6361 | 107 | 16 |
| Real-ESRGAN x4plus (x2plus at 2x) | 20 | 22.43 | 0.6235 | 0.3346 | 7969 | 1917 |
| Real-ESRGAN anime 6B | 20 | 22.03 | 0.6216 | 0.3829 | 2623 | 1962 |
| DCCI edge-directed (prototype, numpy) | 20 | 23.77 | 0.6238 | 0.6122 | 889 | – |

Best PSNR: **Mabrig BEFORE, defaults** · best SSIM: **Mabrig BEFORE, defaults** · best LPIPS: **Real-ESRGAN x4plus (x2plus at 2x)** — *the distortion and perceptual metrics disagree here.*

Same protocol on the first 10 images only, so the methods that only ran on that subset can be compared like for like:

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 10 | 24.50 | 0.6434 | 0.6825 | 4 | 4 |
| canvas drawImage ("high") | 10 | 24.54 | 0.6452 | 0.6891 | 9 | 4 |
| ImageMagick Catmull-Rom | 10 | 24.54 | 0.6437 | 0.6802 | 323 | 20 |
| ImageMagick Lanczos | 10 | 24.53 | 0.6428 | 0.6852 | 339 | 20 |
| Mabrig BEFORE, plain | 10 | 24.56 | 0.6447 | 0.6711 | 87 | 5 |
| Mabrig BEFORE, defaults | 10 | 24.63 | 0.6516 | 0.6304 | 141 | 8 |
| Mabrig AFTER, plain | 10 | 24.53 | 0.6436 | 0.6601 | 58 | 9 |
| Mabrig AFTER, defaults | 10 | 24.60 | 0.6505 | 0.6183 | 107 | 16 |
| waifu2x cunet (ncnn) | 10 | 24.54 | 0.6487 | 0.5738 | 14191 | 1215 |
| Upscayl standard-4x (ncnn) | 10 | 22.75 | 0.6213 | 0.3308 | 68686 | 2068 |
| Real-ESRGAN x4plus (x2plus at 2x) | 10 | 22.76 | 0.6213 | 0.3305 | 7969 | 1917 |
| Real-ESRGAN anime 6B | 10 | 22.30 | 0.6201 | 0.3833 | 2623 | 1962 |
| DCCI edge-directed (prototype, numpy) | 10 | 24.58 | 0.6453 | 0.5972 | 889 | – |

Best PSNR: **Mabrig BEFORE, defaults** · best SSIM: **Mabrig BEFORE, defaults** · best LPIPS: **Real-ESRGAN x4plus (x2plus at 2x)** — *the distortion and perceptual metrics disagree here.*

### UI screenshots — 2×

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 8 | 29.13 | 0.9466 | 0.1500 | 4 | 4 |
| canvas drawImage ("high") | 8 | 29.40 | 0.9494 | 0.1439 | 9 | 4 |
| ImageMagick Catmull-Rom | 8 | 29.92 | 0.9544 | 0.1194 | 98 | 23 |
| ImageMagick Lanczos | 8 | 30.26 | 0.9562 | 0.1242 | 127 | 23 |
| Mabrig BEFORE, plain | 8 | 30.18 | 0.9569 | 0.1247 | 106 | 6 |
| Mabrig BEFORE, defaults | 8 | 30.48 | 0.9562 | 0.1244 | 167 | 11 |
| Mabrig AFTER, plain | 8 | 29.57 | 0.9524 | 0.1214 | 73 | 13 |
| Mabrig AFTER, defaults | 8 | 29.97 | 0.9530 | 0.1253 | 123 | 20 |
| waifu2x cunet (ncnn) | 8 | 35.21 | 0.9881 | 0.0266 | 11340 | 1066 |
| Upscayl standard-4x (ncnn) | 8 | 29.81 | 0.9618 | 0.0764 | 233367 | 2162 |
| Real-ESRGAN x4plus (x2plus at 2x) | 8 | 29.49 | 0.9554 | 0.0913 | 7929 | 1897 |
| Real-ESRGAN anime 6B | 8 | 28.01 | 0.9498 | 0.0656 | 12599 | 4339 |
| DCCI edge-directed (prototype, numpy) | 8 | 30.00 | 0.9559 | 0.1195 | 669 | – |

Best PSNR: **waifu2x cunet (ncnn)** · best SSIM: **waifu2x cunet (ncnn)** · best LPIPS: **waifu2x cunet (ncnn)**

### UI screenshots — 4×

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 8 | 26.24 | 0.8974 | 0.2863 | 4 | 4 |
| canvas drawImage ("high") | 8 | 26.35 | 0.8986 | 0.2948 | 9 | 4 |
| ImageMagick Catmull-Rom | 8 | 26.60 | 0.9016 | 0.2781 | 103 | 20 |
| ImageMagick Lanczos | 8 | 26.74 | 0.9022 | 0.2792 | 130 | 20 |
| Mabrig BEFORE, plain | 8 | 26.73 | 0.9058 | 0.2742 | 89 | 5 |
| Mabrig BEFORE, defaults | 8 | 26.72 | 0.9053 | 0.2879 | 138 | 8 |
| Mabrig AFTER, plain | 8 | 26.54 | 0.9024 | 0.2604 | 58 | 9 |
| Mabrig AFTER, defaults | 8 | 26.57 | 0.9028 | 0.2758 | 114 | 16 |
| waifu2x cunet (ncnn) | 8 | 28.35 | 0.9409 | 0.1567 | 13838 | 1214 |
| Upscayl standard-4x (ncnn) | 8 | 25.98 | 0.9133 | 0.1595 | 57422 | 2069 |
| Real-ESRGAN x4plus (x2plus at 2x) | 8 | 25.97 | 0.9129 | 0.1609 | 8099 | 1917 |
| Real-ESRGAN anime 6B | 8 | 23.74 | 0.8992 | 0.1187 | 2421 | 2021 |
| DCCI edge-directed (prototype, numpy) | 8 | 26.52 | 0.9022 | 0.2686 | 769 | – |

Best PSNR: **waifu2x cunet (ncnn)** · best SSIM: **waifu2x cunet (ncnn)** · best LPIPS: **Real-ESRGAN anime 6B** — *the distortion and perceptual metrics disagree here.*

### Set14, inputs made with a box downscaler — 2×

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 14 | 29.37 | 0.8477 | 0.2077 | 1 | 2 |
| canvas drawImage ("high") | 14 | 29.77 | 0.8585 | 0.1997 | 3 | 2 |
| ImageMagick Catmull-Rom | 14 | 30.51 | 0.8777 | 0.1589 | 88 | 20 |
| ImageMagick Lanczos | 14 | 30.86 | 0.8842 | 0.1800 | 87 | 20 |
| Mabrig BEFORE, plain | 14 | 30.77 | 0.8808 | 0.1746 | 31 | 3 |
| Mabrig BEFORE, defaults | 14 | 30.52 | 0.8521 | 0.1864 | 49 | 5 |
| Mabrig AFTER, plain | 14 | 30.34 | 0.8769 | 0.1691 | 19 | 6 |
| Mabrig AFTER, defaults | 14 | 30.20 | 0.8497 | 0.1857 | 43 | 9 |
| Real-ESRGAN x4plus (x2plus at 2x) | 14 | 28.05 | 0.8081 | 0.1519 | 2067 | 1506 |
| Real-ESRGAN anime 6B | 14 | 27.42 | 0.8113 | 0.2198 | 2577 | 2682 |
| DCCI edge-directed (prototype, numpy) | 14 | 30.71 | 0.8770 | 0.1602 | 201 | – |

Best PSNR: **ImageMagick Lanczos** · best SSIM: **ImageMagick Lanczos** · best LPIPS: **Real-ESRGAN x4plus (x2plus at 2x)** — *the distortion and perceptual metrics disagree here.*

### Set14, inputs made with a box downscaler — 4×

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 14 | 25.50 | 0.6880 | 0.4309 | 1 | 2 |
| canvas drawImage ("high") | 14 | 25.66 | 0.6927 | 0.4508 | 3 | 2 |
| ImageMagick Catmull-Rom | 14 | 26.10 | 0.7116 | 0.4279 | 105 | 20 |
| ImageMagick Lanczos | 14 | 26.27 | 0.7162 | 0.4340 | 116 | 20 |
| Mabrig BEFORE, plain | 14 | 26.24 | 0.7156 | 0.4168 | 27 | 2 |
| Mabrig BEFORE, defaults | 14 | 26.05 | 0.6933 | 0.4176 | 42 | 4 |
| Mabrig AFTER, plain | 14 | 26.00 | 0.7105 | 0.4011 | 16 | 4 |
| Mabrig AFTER, defaults | 14 | 25.84 | 0.6892 | 0.4040 | 30 | 7 |
| Real-ESRGAN x4plus (x2plus at 2x) | 14 | 25.30 | 0.6933 | 0.2317 | 2130 | 1493 |
| Real-ESRGAN anime 6B | 14 | 24.18 | 0.6637 | 0.3157 | 790 | 1629 |
| DCCI edge-directed (prototype, numpy) | 14 | 26.23 | 0.7126 | 0.3662 | 222 | – |

Best PSNR: **ImageMagick Lanczos** · best SSIM: **ImageMagick Lanczos** · best LPIPS: **Real-ESRGAN x4plus (x2plus at 2x)** — *the distortion and perceptual metrics disagree here.*

### Set14, inputs made with ImageMagick Lanczos — 2×

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 14 | 29.56 | 0.8517 | 0.2133 | 1 | 2 |
| canvas drawImage ("high") | 14 | 30.02 | 0.8621 | 0.2077 | 3 | 2 |
| ImageMagick Catmull-Rom | 14 | 30.59 | 0.8784 | 0.1700 | 93 | 20 |
| ImageMagick Lanczos | 14 | 31.01 | 0.8875 | 0.1960 | 90 | 20 |
| Mabrig BEFORE, plain | 14 | 31.01 | 0.8840 | 0.1907 | 34 | 3 |
| Mabrig BEFORE, defaults | 14 | 30.74 | 0.8563 | 0.1961 | 50 | 5 |
| Mabrig AFTER, plain | 14 | 30.65 | 0.8806 | 0.1817 | 20 | 6 |
| Mabrig AFTER, defaults | 14 | 30.45 | 0.8542 | 0.1931 | 43 | 9 |
| Real-ESRGAN x4plus (x2plus at 2x) | 14 | 28.08 | 0.8125 | 0.1521 | 1871 | 1485 |
| Real-ESRGAN anime 6B | 14 | 27.20 | 0.8110 | 0.2250 | 2454 | 2653 |
| DCCI edge-directed (prototype, numpy) | 14 | 30.73 | 0.8767 | 0.1786 | 205 | – |

Best PSNR: **Mabrig BEFORE, plain** · best SSIM: **ImageMagick Lanczos** · best LPIPS: **Real-ESRGAN x4plus (x2plus at 2x)** — *the distortion and perceptual metrics disagree here.*

### Set14, inputs made with ImageMagick Lanczos — 4×

| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |
|---|--:|--:|--:|--:|--:|--:|
| canvas drawImage (default, "low") | 14 | 25.69 | 0.6892 | 0.4332 | 1 | 2 |
| canvas drawImage ("high") | 14 | 25.89 | 0.6954 | 0.4531 | 3 | 2 |
| ImageMagick Catmull-Rom | 14 | 26.24 | 0.7106 | 0.4323 | 110 | 20 |
| ImageMagick Lanczos | 14 | 26.44 | 0.7187 | 0.4389 | 110 | 20 |
| Mabrig BEFORE, plain | 14 | 26.45 | 0.7176 | 0.4215 | 24 | 2 |
| Mabrig BEFORE, defaults | 14 | 26.28 | 0.6984 | 0.4174 | 41 | 4 |
| Mabrig AFTER, plain | 14 | 26.23 | 0.7128 | 0.4031 | 16 | 4 |
| Mabrig AFTER, defaults | 14 | 26.06 | 0.6944 | 0.4011 | 27 | 7 |
| Real-ESRGAN x4plus (x2plus at 2x) | 14 | 25.41 | 0.6969 | 0.2378 | 2072 | 1521 |
| Real-ESRGAN anime 6B | 14 | 24.07 | 0.6625 | 0.3171 | 793 | 1597 |
| DCCI edge-directed (prototype, numpy) | 14 | 26.31 | 0.7095 | 0.3790 | 243 | – |

Best PSNR: **Mabrig BEFORE, plain** · best SSIM: **ImageMagick Lanczos** · best LPIPS: **Real-ESRGAN x4plus (x2plus at 2x)** — *the distortion and perceptual metrics disagree here.*
