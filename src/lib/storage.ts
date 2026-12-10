// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Luca Knaak
// Portions Copyright (c) 2026 Deep Network GmbH
import { mkdir, readFile, writeFile, unlink } from "fs/promises";
import path from "path";
import { BlobServiceClient, type ContainerClient } from "@azure/storage-blob";
import { DefaultAzureCredential } from "@azure/identity";

// Signature image storage, in order of preference:
//   1. AZURE_STORAGE_ACCOUNT_URL + a managed identity (production). No
//      account key ever touches the app, so the only way to read/write
//      signatures is the App Service's own identity holding a scoped
//      "Storage Blob Data Contributor" role — a broad Owner/Contributor
//      role on the storage account (a management-plane role) no longer
//      implies data-plane blob access once Shared Key access is disabled
//      on the account. This closes the "any developer can download/delete
//      anyone's signature via the storage account" hole.
//   2. AZURE_STORAGE_CONNECTION_STRING (an account key) — kept only as a
//      fallback for local testing against a real storage account; don't use
//      this in production.
//   3. Local storage/ directory (dev without Azure Storage configured).
const CONTAINER = "signatures";
const STORAGE_ROOT = path.join(process.cwd(), "storage");

let container: ContainerClient | null | undefined;

function getContainer(): ContainerClient | null {
  if (container === undefined) {
    const accountUrl = process.env.AZURE_STORAGE_ACCOUNT_URL;
    const connectionString = process.env.AZURE_STORAGE_CONNECTION_STRING;
    if (accountUrl) {
      container = new BlobServiceClient(accountUrl, new DefaultAzureCredential()).getContainerClient(CONTAINER);
    } else if (connectionString) {
      console.warn(
        "Using AZURE_STORAGE_CONNECTION_STRING (an account key) for signature storage — " +
          "prefer AZURE_STORAGE_ACCOUNT_URL with a managed identity in production; " +
          "an account key bypasses per-identity RBAC entirely."
      );
      container = BlobServiceClient.fromConnectionString(connectionString).getContainerClient(CONTAINER);
    } else {
      console.warn("No Azure Storage configuration found — storing signatures on the local filesystem.");
      container = null;
    }
  }
  return container;
}

// Stored paths keep the historical "signatures/<file>" shape (older rows may
// use a backslash separator); the blob name is just the file part.
function blobName(relPath: string): string {
  return relPath.split(/[\\/]/).pop()!;
}

export async function saveSignature(userId: string, ext: string, data: Buffer): Promise<string> {
  const name = `${userId}.${ext}`;
  const azure = getContainer();
  if (azure) {
    await azure.createIfNotExists();
    await azure.getBlockBlobClient(name).uploadData(data, {
      blobHTTPHeaders: { blobContentType: contentTypeForSignature(name) },
    });
  } else {
    const dir = path.join(STORAGE_ROOT, "signatures");
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, name), data);
  }
  return `signatures/${name}`;
}

export async function readStoredFile(relPath: string): Promise<Buffer> {
  const azure = getContainer();
  if (azure) return azure.getBlockBlobClient(blobName(relPath)).downloadToBuffer();
  return readFile(path.join(STORAGE_ROOT, relPath));
}

export async function deleteStoredFile(relPath: string): Promise<void> {
  const azure = getContainer();
  if (azure) {
    await azure.getBlockBlobClient(blobName(relPath)).deleteIfExists();
  } else {
    await unlink(path.join(STORAGE_ROOT, relPath)).catch(() => {});
  }
}

export function contentTypeForSignature(relPath: string): string {
  const ext = path.extname(relPath).toLowerCase();
  return ext === ".png" ? "image/png" : ext === ".svg" ? "image/svg+xml" : "image/jpeg";
}
