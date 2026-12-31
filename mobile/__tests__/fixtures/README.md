# Test fixtures

## indian-payment-sms-dataset.json

From the [Indian Payment SMS Corpus](https://github.com/skyaara/indian-payment-sms-dataset)
v0.2.0 (commit `ef81c75`) by SplitEasy contributors, licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Changed: each row is trimmed to `id`, `sender`, `kind`, `sms` (escaped line
breaks turned into real ones) and part of `expected`, with the amount renamed
to `amount_paise`. Every message in it is synthetic: none is a real person's SMS.
