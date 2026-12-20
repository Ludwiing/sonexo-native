// Matches desktop/src/vault.rs. The 36-byte header authenticates the magic,
// version, salt and nonce. CommonCrypto derives the key in SXProfiles.m.
import Foundation
import CryptoKit

@objc(SXProfilesCrypto) final class SXProfilesCrypto: NSObject {
    private static let prefix = Data([83,79,78,69,88,79,0,1])
    private static let limit = 64 * 1024 * 1024
    @objc(seal:header:key:) static func seal(_ bytes: Data, header: Data, key: Data) -> Data? {
        guard bytes.count <= limit - 52, key.count == 32, header.count == 36, header.starts(with: prefix),
              let iv = try? AES.GCM.Nonce(data: header.suffix(12)),
              let sealed = try? AES.GCM.seal(bytes, using: SymmetricKey(data:key), nonce:iv, authenticating:header)
        else { return nil }
        var result = header
        result.append(sealed.ciphertext)
        result.append(sealed.tag)
        return result
    }
    @objc(open:key:) static func open(_ file: Data, key: Data) -> Data? {
        guard key.count == 32, file.count >= 52, file.count <= limit, file.starts(with:prefix),
              let box = try? AES.GCM.SealedBox(combined:Data(file.dropFirst(24)))
        else { return nil }
        return try? AES.GCM.open(box,using:SymmetricKey(data:key),authenticating:Data(file.prefix(36)))
    }
}
