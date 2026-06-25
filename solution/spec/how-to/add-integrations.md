# How to add external integrations

You want to add a new API, database, or transport layer.

1. **Create the Port:** Define an interface in [src/domain/ports/](../../src/domain/ports/). The domain MUST NOT know about external details.
2. **Create the Adapter:** Implement the interface in [src/infra/](../../src/infra/).
3. **Inject the Dependency:** Wire the adapter in [composition.ts](../../src/composition.ts).
4. **Never skip the layer:** The use case in [src/usecase/](../../src/usecase/) can only import from `domain/`. It must never import from `infra/`.
