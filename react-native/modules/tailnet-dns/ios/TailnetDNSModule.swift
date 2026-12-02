import Darwin
import ExpoModulesCore

public class TailnetDNSModule: Module {
  public func definition() -> ModuleDefinition {
    Name("TailnetDNS")

    AsyncFunction("lookupIPv4") { (host: String) -> [String] in
      var hints = addrinfo()
      hints.ai_family = AF_INET
      var addresses: UnsafeMutablePointer<addrinfo>?
      guard getaddrinfo(host, nil, &hints, &addresses) == 0, let first = addresses else { return [] }
      defer { freeaddrinfo(first) }

      var results: [String] = []
      var current: UnsafeMutablePointer<addrinfo>? = first
      let capacity = Int(INET_ADDRSTRLEN)
      while let entry = current {
        let address = entry.pointee
        current = address.ai_next
        var buffer = [CChar](repeating: 0, count: capacity)
        if getnameinfo(address.ai_addr, address.ai_addrlen, &buffer, socklen_t(capacity), nil, 0, NI_NUMERICHOST) == 0 {
          results.append(String(cString: buffer))
        }
      }
      return results
    }
  }
}
