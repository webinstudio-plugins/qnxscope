# Validation fixture

[sarif-schema-2.1.0.json](./sarif-schema-2.1.0.json) is the unmodified Draft 4 JSON Schema from the [OASIS SARIF Technical Committee](https://github.com/oasis-tcs/sarif-spec/blob/main/sarif-2.1/schema/sarif-schema-2.1.0.json). The source file's SHA-256 using LF line endings is `c3b4bb2d6093897483348925aaa73af03b3e3f4bd4ca38cef26dcb4212a2682e`. See the [OASIS repository terms](https://github.com/oasis-tcs/sarif-spec/blob/main/LICENSE.md).

The test suite loads this schema locally with Ajv Draft 4 and URI formats enabled. It validates the emitted reports and deliberately rejects a zero-based source line.
