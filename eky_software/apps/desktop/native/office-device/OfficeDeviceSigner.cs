using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using Microsoft.Win32.SafeHandles;

internal static class OfficeDeviceSigner
{
    internal const string ProductionName = "EKY-OfficeRead-Pilot-v1";
    private const string ProviderName = "Microsoft Platform Crypto Provider";
    private static readonly CngProvider Provider = new CngProvider(ProviderName);
    private const int Silent = 0x40;

    [DllImport("ncrypt.dll", CharSet = CharSet.Unicode)]
    private static extern int NCryptGetProperty(SafeNCryptProviderHandle handle, string name,
        [Out] byte[] value, int capacity, out int used, int flags);

    [DllImport("ncrypt.dll")]
    private static extern int NCryptSignHash(SafeNCryptKeyHandle key, IntPtr padding,
        byte[] digest, int digestBytes, [Out] byte[] signature, int capacity, out int used, int flags);

    private static void Require(bool ok) { if (!ok) throw new InvalidOperationException(); }

    private static byte[] PublicKey(CngKey key, string name)
    {
        Require(key.Provider.Provider == ProviderName && !key.IsEphemeral && !key.IsMachineKey &&
            key.KeyName == name && key.AlgorithmGroup == CngAlgorithmGroup.ECDsa &&
            key.KeyUsage == CngKeyUsages.Signing && key.ExportPolicy == CngExportPolicies.None);
        using (var provider = key.ProviderHandle) {
            var flags = new byte[4];
            int used;
            Require(NCryptGetProperty(provider, "Impl Type", flags, flags.Length, out used, 0) == 0 &&
                used == 4 && (BitConverter.ToUInt32(flags, 0) & 1) != 0);
        }

        // Some TPM providers report KeySize = 0. ECS1 below selects ECDSA P-256 exactly.
        byte[] point = key.Export(CngKeyBlobFormat.EccPublicBlob);
        Require(point.Length == 72 && BitConverter.ToUInt32(point, 0) == 0x31534345 &&
            BitConverter.ToUInt32(point, 4) == 32);
        var prefix = new byte[] {0x30,0x59,0x30,0x13,0x06,0x07,0x2a,0x86,0x48,0xce,0x3d,0x02,0x01,
            0x06,0x08,0x2a,0x86,0x48,0xce,0x3d,0x03,0x01,0x07,0x03,0x42,0x00,0x04};
        var der = new byte[91];
        Buffer.BlockCopy(prefix, 0, der, 0, prefix.Length);
        Buffer.BlockCopy(point, 8, der, prefix.Length, 64);
        return der;
    }

    private static byte[] Digest(Stream input)
    {
        var digest = new byte[32];
        int offset = 0;
        while (offset != digest.Length) {
            int read = input.Read(digest, offset, digest.Length - offset);
            Require(read > 0);
            offset += read;
        }
        Require(input.ReadByte() == -1);
        return digest;
    }

    internal static int Run(string name, string[] args)
    {
        try {
            Require(args.Length == 1);
            string mode = args[0];
            bool create = mode == "create-new";
            Require(create || mode == "read-public" || mode == "show-fingerprint" || mode == "sign");
            byte[] digest = mode == "sign" ? Digest(Console.OpenStandardInput()) : null;
            var parameters = new CngKeyCreationParameters {
                Provider = Provider, KeyUsage = CngKeyUsages.Signing, ExportPolicy = CngExportPolicies.None,
                KeyCreationOptions = CngKeyCreationOptions.None
            };
            // No overwrite flag, machine-key flag, software fallback, or key creation on lookup.
            using (var key = create ? CngKey.Create(CngAlgorithm.ECDsaP256, name, parameters) :
                    CngKey.Open(name, Provider, CngKeyOpenOptions.Silent)) {
                try {
                    byte[] output = PublicKey(key, name);
                    if (mode == "show-fingerprint") {
                        using (var hash = SHA256.Create()) {
                            Console.WriteLine("EKY | Toimiston laiteavain");
                            Console.WriteLine("Sormenjälki (SHA-256, julkinen SPKI)");
                            Console.WriteLine(BitConverter.ToString(hash.ComputeHash(output)).Replace("-", ":"));
                        }
                        return 0;
                    }
                    if (mode == "sign") {
                        output = new byte[64];
                        int used;
                        using (var handle = key.Handle) {
                            Require(NCryptSignHash(handle, IntPtr.Zero, digest, digest.Length, output,
                                output.Length, out used, Silent) == 0 && used == 64);
                        }
                    }
                    using (var stdout = Console.OpenStandardOutput()) {
                        stdout.Write(output, 0, output.Length);
                        stdout.Flush();
                    }
                } catch {
                    // Only creation owns a rollback handle. Existing keys are never deleted here.
                    if (create) key.Delete();
                    throw;
                }
            }
            return 0;
        } catch { return 1; }
    }

    public static int Main(string[] args) { return Run(ProductionName, args); }
}
