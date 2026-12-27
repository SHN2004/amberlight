# Free models that can call a tool

Checked once on 27 December 2026 with one easy request, "Refund 300 for order A-17.", and one refund tool. "Correct" means the model called the tool with the right order and amount. One try is not a success rate, and free services change often.

| Model | Through | Result | Seconds |
|---|---|---|---|
| Gemma 4 E2B (4-bit) | LM Studio, on an RX 7700 XT or 7800 XT | Correct | 2.7 |
| Gemma 4 26B A4B | Google | Correct, after one "high demand" error | 4.1 |
| Gemini 3.1 Flash-Lite | Google | Correct | 1.0 |
| Gemini 3.5 Flash-Lite | Google | Correct | 1.2 |
| LFM3 1.7B | OpenRouter | Correct | 0.9 |
| INTELLECT-4 | OpenRouter | Correct | 1.1 |
| Nemotron 3.5 Super VL | OpenRouter | Correct | 1.9 |
| Nemotron 3 Nano Omni | OpenRouter | Correct | 3.7 |
| Flint 1.1 | OpenRouter | Correct | 3.9 |
| Nemotron 3.5 Lightning | OpenRouter | Correct | 11.6 |
| Gemma 4 31B | Google, OpenRouter | Too busy to answer | |
| Gemma 4 26B A4B | OpenRouter | Too busy to answer | |
| GLM 5.3 | OpenRouter | Too busy to answer | |
| Particle-1 | OpenRouter | Too busy to answer | |
| Gemini 3.5 Flash, Gemini 3.8 Flash | Google | No answer in 15 seconds, three times | |
| Nemotron 3 Ultra | OpenRouter | Provider error 404 | |
| ScaleDown Toolcall | OpenRouter | Provider error 502 | |

OpenRouter allows 50 free requests a day without credit. One evaluation run needs several requests.
