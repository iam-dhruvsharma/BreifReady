---
base_model: Qwen/Qwen3-4B-Instruct-2507
library_name: peft
pipeline_tag: text-generation
tags:
- base_model:adapter:Qwen/Qwen3-4B-Instruct-2507
- lora
- sft
- transformers
- trl
- unsloth
---

---
base_model: Qwen/Qwen3-4B-Instruct-2507
library_name: peft
pipeline_tag: text-generation
license: apache-2.0   # must be compatible with the base model's license
language:
- en
tags:
- lora
- peft
- sft
- unsloth
- trl
- requirements-engineering
- structured-output
---

# BriefReady Qwen3-4B LoRA

A LoRA adapter for **Qwen3-4B-Instruct-2507** that turns a raw client message
into structured, evidence-backed project requirements. It powers
[BriefReady](https://github.com/iam-dhruvsharma/BriefReady), a tool that helps
freelancers and teams turn client conversations into clear project briefs.

## What it does

Given a client request, the model produces JSON that:
- **Extracts requirements** and labels each `confirmed`, `unclear`, or `missing`
- **Quotes the source** – every confirmed/unclear item includes a verbatim
  `source_quote` from the original message
- **Generates clarification questions** for unclear or missing items
- **Drafts a project brief** (Markdown body plus a checklist)

## Intended use
- Analysing client briefs, emails, and call notes for software/web/design projects
- Always with a human reviewing the output before it is shared with a client

**Out of scope:** legal, medical, or financial advice; non-English requests
(<update if tested>); use as an autonomous decision-maker.

## Quick start

```python
import torch
from transformers import AutoModelForCausalLM, AutoTokenizer
from peft import PeftModel

base = "Qwen/Qwen3-4B-Instruct-2507"
adapter = "AaravKr002/briefready-qwen3-lora"

tokenizer = AutoTokenizer.from_pretrained(base)
model = AutoModelForCausalLM.from_pretrained(base, torch_dtype="auto", device_map="auto")
model = PeftModel.from_pretrained(model, adapter)

system = (
    "You extract software project requirements from a client request. "
    "Respond ONLY with valid JSON matching: "
    '{"items": [{"description": string, "status": "confirmed" | "unclear" | "missing", '
    '"source_quote": string | null}]}. '
    "Every confirmed or unclear item MUST include an exact verbatim substring "
    "source_quote from the original request. Missing items MUST have source_quote set to null."
)
request = "Build a booking portal with email login. Maybe add SMS reminders."

messages = [
    {"role": "system", "content": system},
    {"role": "user", "content": f"Project title: Clinic Portal\n\nOriginal request:\n{request}"},
]
inputs = tokenizer.apply_chat_template(
    messages, add_generation_prompt=True, return_tensors="pt"
).to(model.device)
out = model.generate(inputs, max_new_tokens=1024, temperature=0.2, do_sample=True)
print(tokenizer.decode(out[0][inputs.shape[1]:], skip_special_tokens=True))
```

## Example output

```json
{
  "items": [
    {"description": "Booking portal with email login", "status": "confirmed",
     "source_quote": "booking portal with email login"},
    {"description": "SMS reminders", "status": "unclear",
     "source_quote": "Maybe add SMS reminders."},
    {"description": "Who can manage bookings", "status": "missing", "source_quote": null}
  ]
}
```

## Training details

| | |
|---|---|
| Base model | Qwen/Qwen3-4B-Instruct-2507 |
| Method | Supervised fine-tuning (SFT) with LoRA, via Unsloth + TRL |
| LoRA rank / alpha / dropout | 8 / 16 / 0 |
| Target modules | q, k, v, o, gate, up, down projections |
| Adapter size | ~66 MB |
| Dataset | <describe: size, how created, synthetic vs. real, link if public> |
| Epochs / LR / batch size | <fill in> |
| Hardware | <e.g. Colab T4> |
