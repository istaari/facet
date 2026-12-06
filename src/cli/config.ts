import { z } from "zod";

/** Raised when the environment does not provide a valid Facet configuration. */
export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

const configSchema = z.object({
  repositoryPath: z.string().min(1, "Set FACET_REPOSITORY_PATH to the checkout path."),
  dataDirectory: z.string().min(1, "Set FACET_DATA_DIRECTORY to a writable local directory."),
});

/** Validated Facet configuration. */
export type FacetConfig = z.infer<typeof configSchema>;

/**
 * Read and validate configuration from the environment.
 *
 * The environment is a trust boundary, so the values are validated here and
 * never again in the trusted internal layers.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): FacetConfig {
  const result = configSchema.safeParse({
    repositoryPath: env["FACET_REPOSITORY_PATH"],
    dataDirectory: env["FACET_DATA_DIRECTORY"],
  });

  if (!result.success) {
    const reasons = result.error.issues.map((issue) => issue.message).join(" ");
    throw new ConfigError(`Invalid Facet configuration. ${reasons}`);
  }

  return result.data;
}
