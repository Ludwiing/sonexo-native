// Sonexo TV v1. The WebCrypto receiver and desktop/src/tv/wire.rs use the
// same nonce | ciphertext | 16-byte tag format, with the mailbox as AAD.
import Foundation
import CryptoKit

@objc(SXTVCrypto)
final class SXTVCrypto: NSObject {
    private static func derive(_ seed: Data, _ label: String) -> Data {
        var hasher = SHA256()
        hasher.update(data: seed)
        hasher.update(data: Data(label.utf8))
        return Data(hasher.finalize())
    }

    @objc(address:label:)
    static func address(_ seed: Data, label: String) -> String {
        derive(seed, label).map { String(format: "%02x", $0) }.joined()
    }

    private static func encode(_ bytes: Data) -> String {
        bytes.base64EncodedString().replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    @objc(seal:address:seed:)
    static func seal(_ text: String, address: String, seed: Data) -> String? {
        guard seed.count == 32, text.utf8.count <= 35972 else { return nil }
        let key = SymmetricKey(data: derive(seed, "sdp"))
        guard let box = try? AES.GCM.seal(Data(text.utf8), using: key, authenticating: Data(address.utf8)),
              let packet = box.combined else { return nil }
        return encode(packet)
    }

    @objc(openPacket:address:seed:)
    static func openPacket(_ message: String, address: String, seed: Data) -> String? {
        let n = message.utf8.count
        guard seed.count == 32, (40...48000).contains(n), n % 4 != 1 else { return nil }
        let base = message.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
            + String(repeating: "=", count: (4-n%4)%4)
        guard let packet = Data(base64Encoded: base), encode(packet) == message,
              let box = try? AES.GCM.SealedBox(combined: packet) else { return nil }
        let key = SymmetricKey(data: derive(seed, "sdp"))
        guard let data = try? AES.GCM.open(box, using: key, authenticating: Data(address.utf8)) else { return nil }
        return String(data: data, encoding: .utf8)
    }
}
