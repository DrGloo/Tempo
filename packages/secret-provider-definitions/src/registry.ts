import { makeSecretProviderDefinitionRegistry } from "@drgloo/secret-provider-core/shared/definition";
import * as OnePassword from "@drgloo/secret-provider-onepassword/shared/definition";

export const builtInSecretProviderDefinitions = makeSecretProviderDefinitionRegistry([
  OnePassword.definition,
]);
