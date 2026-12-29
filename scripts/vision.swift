// Usage: swift vision.swift VERSION [en-US,fr-FR] > observations.json
import Foundation
import Vision
import CryptoKit
struct Job: Decodable {
    let id, file: String
    let roi: [Int]?
    let size: [Int]
}
func digest(_ data: Data) -> String {
    SHA256.hash(data:data).map { String(format:"%02x",$0) }.joined()
}
guard CommandLine.arguments.count >= 2 else { exit(1) }
let dir=URL(fileURLWithPath:CommandLine.arguments[1],isDirectory:true).resolvingSymlinksInPath()
func get(_ file:String) throws -> Data {
    let url=dir.appendingPathComponent(file).standardizedFileURL.resolvingSymlinksInPath()
    guard url.path.hasPrefix(dir.path+"/") else { throw CocoaError(.fileReadNoPermission) }
    return try Data(contentsOf:url)
}
let langs=CommandLine.arguments.count>2 ? CommandLine.arguments[2].components(separatedBy:",") : ["en-US"]
let jobs=try JSONDecoder().decode([Job].self,from:get("09-QA/ocr-input.json"))
let seal=digest(try get("04-Design/lock.json"))
var results=[String:Any]()
for job in jobs {
    guard job.file=="04-Design/"+job.id+".png",!job.id.contains("/"), job.size.count==2 else {exit(1)}
    let png=try get(job.file)
    func detect(_ rect:CGRect?) throws -> [String] {
        let r=VNRecognizeTextRequest()
        r.recognitionLevel = .accurate
        r.usesLanguageCorrection=false
        r.recognitionLanguages=langs
        r.minimumTextHeight=0.004
        if let rect=rect { r.regionOfInterest=rect }
        try VNImageRequestHandler(data:png, options:[:]).perform([r])
        return (r.results ?? []).compactMap { $0.topCandidates(1).first?.string }
    }
    let whole=try detect(nil)
    var region=[String](), wide=[String]()
    if let box=job.roi,box.count==4 {
        let w=Double(job.size[0]), h=Double(job.size[1])
        let x=max(0,Double(box[0])-25),y=max(0,Double(box[1])-25)
        let endX=min(w,Double(box[2])+25),endY=min(h,Double(box[3])+25)
        region=try detect(CGRect(x:x/w,y:1-endY/h,width:(endX-x)/w,height:(endY-y)/h))
        // A wider crop can disambiguate a serif or a small glyph. Keep both readings.
        let left=max(0,Double(box[0])-0.04*w), top=max(0,Double(box[1])-0.035*h)
        let right=min(w,Double(box[2])+0.07*w), bottom=min(h,Double(box[3])+0.02*h)
        wide=try detect(CGRect(x:left/w,y:1-bottom/h,width:(right-left)/w,height:(bottom-top)/h))
    }
    let sha=digest(png)
    results[job.id]=["lock":seal,"sha256":sha,"ocr":["sha256":sha,"full":whole,"region":region,"wide":wide,"languages":langs]]
}
FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject:results,options:[.sortedKeys,.prettyPrinted]))
