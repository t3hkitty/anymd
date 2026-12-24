// Express routing rule inside vault-webhook-server.cjs on Port 3050:
// Enforces .bak snapshot + atomic .tmp rename on every write/append (zero dry-run modes).
app.post('/webhook/:vaultName', async (req, res) => {
  const { vaultName } = req.params;
  const rawFilename = String(req.query.filename || `Zettel_${Date.now()}.md`);
  const filename = path.basename(rawFilename);
  const { content, append } = req.body || {};

  // Enforce directory isolation rules (e.g. sandbox_vault)
  const safeVault = path.basename(String(vaultName || 'sandbox_vault'));
  const targetDir = path.join(process.cwd(), 'vaults', safeVault);
  const targetFile = path.join(targetDir, filename);
  const bakFile = `${targetFile}.bak`;
  const tmpSuffix = `${process.pid}.${Date.now()}.tmp`;

  try {
    await fs.mkdir(targetDir, { recursive: true });

    let existing = '';
    let hasExisting = false;
    try {
      existing = await fs.readFile(targetFile, 'utf-8');
      hasExisting = true;
    } catch {
      hasExisting = false;
    }

    if (hasExisting) {
      const bakTmp = `${bakFile}.${tmpSuffix}`;
      await fs.writeFile(bakTmp, existing, 'utf-8');
      await fs.rename(bakTmp, bakFile);
    }

    const nextPayload = append && hasExisting
      ? `${existing}\n${String(content ?? '')}`
      : String(content ?? '');

    const writeTmp = `${targetFile}.${tmpSuffix}`;
    await fs.writeFile(writeTmp, nextPayload, 'utf-8');
    await fs.rename(writeTmp, targetFile);

    console.log(`[Synced] Atomically wrote local file: ${targetFile}${hasExisting ? ' (.bak updated)' : ''}`);
    res.json({ success: true, file: filename, bak: hasExisting ? path.basename(bakFile) : null });
  } catch (err) {
    console.error(`[Error] Failed to write payload: ${err.message}`);
    res.status(500).json({ error: err.message });
  }
});