import { AccessTokenCredentialsProvider } from "@ydbjs/auth/access-token";
import { Driver } from "@ydbjs/core";
import { query } from "@ydbjs/query";

export async function createYdbClient({
  connectionString = process.env.YDB_CONNECTION_STRING,
  token = process.env.YDB_ACCESS_TOKEN_CREDENTIALS
} = {}) {
  if (typeof connectionString !== "string" || !connectionString.trim()) {
    throw new Error("YDB_CONNECTION_STRING is required.");
  }
  if (typeof token !== "string" || !token.trim()) {
    throw new Error("A YDB IAM/access token is required.");
  }

  const driver = new Driver(connectionString, {
    credentialsProvider: new AccessTokenCredentialsProvider({ token }),
    "ydb.sdk.enable_discovery": false
  });

  try {
    await driver.ready();
    return { driver, sql: query(driver), close: () => driver.close() };
  } catch (error) {
    driver.close();
    throw error;
  }
}
