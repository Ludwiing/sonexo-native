// The same sonexo-sealed-v1 envelope and integer-indexed music document as Desktop.
// CryptoKit supplies authenticated encryption. The code is a local key, never an OAuth code.
import Foundation
import CryptoKit

private func filename(_ settings: Bool) -> Data {
    Data((settings ? "sonexo-settings-v1.json" : "sonexo-library-v1.json").utf8)
}
private struct Preferences: Codable {
    let version: UInt8
    let github_user_id: UInt64
    let player: String
    let autoplay, different_artist: Bool
    let volume: UInt8
    let affinity: [UInt8]
    static func validated(_ data: Data, _ user: UInt64) -> NSDictionary? {
        guard data.count <= 4096, user != 0, let q = try? JSONDecoder().decode(Preferences.self, from:data),
              q.version == 1, q.github_user_id == user, ["preview","youtube","youtube_music"].contains(q.player),
              q.volume <= 100, q.affinity.count == 8, q.affinity.allSatisfy({ $0 <= 100 }),
              q.affinity.contains(where: { $0 > 0 }),
              let parsed = try? JSONSerialization.jsonObject(with:data), let prefs = parsed as? NSDictionary,
              prefs.count == 7 else { return nil }
        return prefs
    }
}
private let alphabet = Array("0123456789ABCDEFGHJKMNPQRSTVWXYZ".utf8)
private struct Envelope: Codable {
    let sonexo, key: String
    let nonce, data: Data
}
private struct Song: Codable {
    let title, artist, album, album_artist: String
    let album_id: UInt64
    let year, number: UInt16
    let duration: UInt32
    let bpm: Double
    var identity: [Data] { [Data(artist.utf8), Data(title.utf8), Data(album.utf8)] }
    var valid: Bool {
        !artist.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty &&
        !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty &&
        [artist,title,album,album_artist].allSatisfy { label($0, 512) } &&
        album_id < 1_000_000_000_000_000 && year <= 2200 && duration <= 86400 && (0...999).contains(bpm)
    }
}
private func label(_ s: String, _ max: Int) -> Bool {
    let privatePrefixes = ["~/","../","./","file:","data:","mailto:","ghp_","gho_","ghs_","ghu_","ghr_","github_pat_","ya29.","token=","access_token="]
    guard s.utf16.count <= max, s.rangeOfCharacter(from: .controlCharacters) == nil,
          !s.contains("\\"), !s.contains(":/"), !s.contains("//") else { return false }
    for part in s.lowercased().split(whereSeparator: { $0.isWhitespace }) {
        if (part.hasPrefix("/") && part.count > 1) || privatePrefixes.contains(where: { part.hasPrefix($0) }) { return false }
        if let at = part.firstIndex(of: "@"), at > part.startIndex, part[at...].contains(".") { return false }
    }
    return true
}
private struct Mark: Codable {
    let track: Int
    var liked, saved: Bool
    var plays: UInt32
}
private struct Playlist: Codable { let name: String; let tracks: [Int] }
private struct Galaxy: Codable, Equatable {
    let name: String
    let orbit: Bool
    let tracks: [Int]
    let scores: [Double]
    let weights: [UInt8]
}
private struct Music: Codable {
    var version: UInt8 = 1
    let github_user_id: UInt64
    var tracks = [Song]()
    var orbit = [Mark]()
    var albums = [Int]()
    var playlists = [Playlist]()
    var galaxies = [Galaxy]()
    func valid(_ user: UInt64) -> Bool {
        guard version == 1, user != 0, github_user_id == user, tracks.count <= 5000,
              playlists.count <= 256, galaxies.count <= 256, tracks.allSatisfy({ $0.valid }),
              Set(tracks.map { $0.identity }).count == tracks.count,
              orbit.allSatisfy({ $0.saved || $0.liked || $0.plays >= 21 }) else { return false }
        var used = Set<Int>(), count = 0
        func check(_ ids: [Int]) -> Bool {
            count += ids.count
            guard count <= 10000, Set(ids).count == ids.count, ids.allSatisfy({ tracks.indices.contains($0) }) else { return false }
            used.formUnion(ids)
            return true
        }
        guard check(orbit.map { $0.track }), check(albums) else { return false }
        for p in playlists { if !label(p.name,240) || !check(p.tracks) { return false } }
        for g in galaxies {
            guard label(g.name,240), (1...1000).contains(g.tracks.count), g.tracks.count == g.scores.count,
                  g.scores.allSatisfy({ (0...100.000001).contains($0) }), g.weights.count == 8,
                  g.weights.allSatisfy({ $0 <= 100 }), check(g.tracks) else { return false }
        }
        return used.count == tracks.count
    }
    func json() -> NSDictionary? {
        guard let bytes = try? JSONEncoder().encode(self), bytes.count <= 600 * 1024,
              let parsed = try? JSONSerialization.jsonObject(with: bytes) else { return nil }
        return parsed as? NSDictionary
    }
    static func validated(_ data: Data, _ user: UInt64) -> Music? {
        guard data.count <= 600 * 1024, let obj = try? JSONDecoder().decode(Music.self, from: data),
              obj.valid(user), let original = try? JSONSerialization.jsonObject(with: data),
              obj.json()?.isEqual(original) == true else { return nil }
        return obj
    }
}

@objc(SXGitCrypto) final class SXGitCrypto: NSObject {
    private static func fingerprint(_ key: Data) -> String {
        SHA256.hash(data:key).prefix(4).map { String(format:"%02x",$0) }.joined()
    }
    @objc static func newKey() -> Data {
        SymmetricKey(size: .bits128).withUnsafeBytes { Data($0) }
    }
    @objc(codeForKey:) static func code(for key: Data) -> String? {
        guard key.count == 16 else { return nil }
        let bytes = [UInt8](key) + [Data(SHA256.hash(data:key)).first!]
        var acc: UInt32 = 0, bits = 0, chars = [UInt8]()
        for byte in bytes {
            acc = (acc << 8) | UInt32(byte); bits += 8
            while bits >= 5 {
                bits -= 5
                chars.append(alphabet[Int((acc >> bits) & 31)])
            }
        }
        if bits > 0 { chars.append(alphabet[Int((acc << (5 - bits)) & 31)]) }
        return stride(from:0,to:chars.count,by:4).map { i in
            String(decoding:chars[i..<(i+4)], as:UTF8.self)
        }.joined(separator:"-")
    }
    @objc(keyForCode:) static func key(for code: String) -> Data? {
        guard code.utf8.count <= 100 else { return nil }
        var acc: UInt32 = 0, bits = 0, bytes = Data()
        for var c in code.uppercased().utf8 {
            if c == 32 || c == 45 { continue }
            if c == 79 { c = 48 }
            if c == 73 || c == 76 { c = 49 }
            guard let digit = alphabet.firstIndex(of:c) else { return nil }
            acc = (acc << 5) | UInt32(digit); bits += 5
            if bits >= 8 { bits -= 8; bytes.append(UInt8(truncatingIfNeeded:acc >> bits)) }
        }
        guard bytes.count == 17, bits == 4, acc & 15 == 0 else { return nil }
        let check = bytes.removeLast()
        return Data(SHA256.hash(data:bytes)).first == check ? bytes : nil
    }
    @objc(open:key:owner:settings:) static func open(_ data: Data, key: Data?, owner: UInt64, settings: Bool) -> NSDictionary? {
        guard data.count <= 1_000_000 else { return nil }
        let plain: Data
        if let key = key {
            guard key.count == 16, let box = try? JSONDecoder().decode(Envelope.self,from: data),
                  box.sonexo == "sonexo-sealed-v1", box.nonce.count == 12, box.data.count >= 16,
                  box.key == fingerprint(key), let sealed = try? AES.GCM.SealedBox(combined: box.nonce + box.data),
                  let bytes = try? AES.GCM.open(sealed, using: SymmetricKey(data:key), authenticating:filename(settings))
            else { return nil }
            plain = bytes
        } else {
            // Only private repositories use the raw Desktop document.
            plain = data
        }
        return settings ? Preferences.validated(plain,owner) : Music.validated(plain,owner)?.json()
    }
    @objc(seal:key:owner:settings:) static func seal(_ doc: NSDictionary, key: Data?, owner: UInt64, settings: Bool) -> Data? {
        guard let data = try? JSONSerialization.data(withJSONObject: doc) else { return nil }
        if settings {
            guard Preferences.validated(data,owner) != nil else { return nil }
        } else {
            guard Music.validated(data,owner) != nil else { return nil }
        }
        guard let key = key else { return data }
        guard key.count == 16, let box = try? AES.GCM.seal(data,using: SymmetricKey(data:key),authenticating:filename(settings))
        else { return nil }
        let envelope = Envelope(sonexo:"sonexo-sealed-v1",key:fingerprint(key),nonce:Data(box.nonce),data:box.ciphertext + box.tag)
        guard let bytes = try? JSONEncoder().encode(envelope), bytes.count <= 1_000_000 else { return nil }
        return bytes
    }

    // Additive merge. Never erase desktop playlists, activity, settings, or saved maps.
    @objc(merge:owner:tracks:galaxies:playlists:) static func merge(_ remote: NSDictionary?, owner: UInt64, tracks: [[String:Any]], galaxies: [[String:Any]], playlists: [[String:Any]]) -> NSDictionary? {
        var db = Music(github_user_id: owner)
        if let remote = remote {
            guard let bytes = try? JSONSerialization.data(withJSONObject:remote), let decoded = Music.validated(bytes,owner) else { return nil }
            db = decoded
        }
        var index = [ [Data]: Int ](), marks = [Int:Int](), catalog = [String:[String:Any]]()
        for (i,t) in db.tracks.enumerated() { index[t.identity] = i }
        for (i,m) in db.orbit.enumerated() { marks[m.track] = i }
        for t in tracks where t["local"] as? Bool != true {
            if let id = t["id"] as? String, !id.hasPrefix("file:") { catalog[id] = t }
        }
        func include(_ t: [String:Any]) -> Int? {
            guard let title = t["title"] as? String, let artist = t["artist"] as? String else { return nil }
            let s = Song(title:title,artist:artist,album:t["album"] as? String ?? "",album_artist:t["album_artist"] as? String ?? "",
                         album_id:t["album_id"] as? UInt64 ?? 0,year:t["year"] as? UInt16 ?? 0,number:t["number"] as? UInt16 ?? 0,
                         duration:t["duration"] as? UInt32 ?? 0,bpm:t["bpm"] as? Double ?? 0)
            if let i = index[s.identity] { return i }
            guard s.valid else { return nil }
            let i = db.tracks.count
            db.tracks.append(s); index[s.identity] = i
            return i
        }
        for t in tracks where t["saved"] as? Bool == true {
            guard let id = t["id"] as? String, catalog[id] != nil, let i = include(t) else { continue }
            if let j = marks[i] { db.orbit[j].saved = true }
            else {
                marks[i] = db.orbit.count
                db.orbit.append(Mark(track:i,liked:false,saved:true,plays:0))
            }
        }
        for list in playlists {
            guard let name = list["title"] as? String, label(name,240), let items = list["tracks"] as? [[String:Any]] else { continue }
            var ids = [Int]()
            if let j = db.playlists.firstIndex(where: { $0.name == name }) { ids = db.playlists[j].tracks }
            var known = Set(ids)
            for item in items {
                guard let id = item["id"] as? String, let song = catalog[id], let i = include(song) else { continue }
                if known.insert(i).inserted { ids.append(i) }
            }
            if ids.isEmpty { continue }
            let merged = Playlist(name:name,tracks:ids)
            if let j = db.playlists.firstIndex(where: { $0.name == name }) { db.playlists[j] = merged }
            else { db.playlists.append(merged) }
        }
        for g in galaxies {
            guard let ids = g["tracks"] as? [String], ids.allSatisfy({catalog[$0] != nil}),
                  let name = g["name"] as? String, let scores = g["scores"] as? [Double],
                  let weights = g["weights"] as? [UInt8], let orbit = g["orbit"] as? Bool else { continue }
            let old = db.tracks.count
            let idsInBackup = ids.compactMap { id in catalog[id].flatMap { include($0) } }
            guard idsInBackup.count == ids.count, Set(idsInBackup).count == ids.count else {
                while db.tracks.count > old { index.removeValue(forKey:db.tracks.removeLast().identity) }
                continue
            }
            let map = Galaxy(name:name,orbit:orbit,tracks:idsInBackup,scores:scores,weights:weights)
            if !db.galaxies.contains(map) { db.galaxies.append(map) }
        }
        guard db.valid(owner), !db.tracks.isEmpty else { return nil }
        return db.json()
    }
}
