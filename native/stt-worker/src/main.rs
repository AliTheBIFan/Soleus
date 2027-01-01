//! The worker is deliberately independent of Electron and has no networking.
//! Protocol: UTF-8 newline-delimited JSON on stdout; errors on stderr.
//! Signed little-endian PCM samples, mono, 16 kHz. One source per invocation.
use std::fs::File;
use std::io::{self, BufReader, BufWriter, Read, Write};
use std::path::Path;
use tinyasr::{Models, Transcription, Word};

const VERSION: &str = "soleus-stt-worker/1 tinyasr/388ffb2eb7d3ba39d9c6b39272f2d6a47b1dc454";

fn json_string(s: &str) -> String {
    let mut out = String::from("\"");
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if c.is_control() => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}
fn emit(out: &mut impl Write, words: Vec<Word>) -> io::Result<()> {
    for word in words {
        if word.start.is_finite() && word.end.is_finite() && !word.text.trim().is_empty() {
            writeln!(out, "{{\"type\":\"word\",\"start\":{:.6},\"end\":{:.6},\"join\":{},\"text\":{}}}",
                word.start, word.end, word.join, json_string(&word.text))?;
        }
    }
    Ok(())
}
fn run() -> Result<(), String> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.len() == 1 && args[0] == "--version" { println!("{VERSION}"); return Ok(()); }
    if args.len() != 7 { return Err("Expected model, VAD, PCM, language, beam, threads, hotwords file".into()); }
    let language = &args[3];
    if !matches!(language.as_str(), "fa" | "en") { return Err("Select Persian or English".into()); }
    let beam: usize = args[4].parse().map_err(|_| "Invalid beam")?;
    let threads: usize = args[5].parse().map_err(|_| "Invalid threads")?;
    if !matches!(beam, 1 | 4 | 8) || !(1..=8).contains(&threads) { return Err("Unsupported worker settings".into()); }
    let mut models = Models::load_file(&args[0], &args[1]).map_err(String::from)?;
    models.set_threads(threads);
    let mut tx = Transcription::new(&models, language, beam)?;
    if Path::new(&args[6]).is_file() {
        let text = std::fs::read_to_string(&args[6]).map_err(|e| e.to_string())?;
        let phrases: Vec<&str> = text.lines().map(str::trim).filter(|v| !v.is_empty()).take(100).collect();
        if !phrases.is_empty() { tx.set_context_phrases(&phrases, tinyasr::DEFAULT_CONTEXT_SCORE); }
    }
    let file = File::open(&args[2]).map_err(|e| e.to_string())?;
    let mut remaining = file.metadata().map_err(|e| e.to_string())?.len();
    if remaining == 0 || remaining % 2 != 0 { return Err("Invalid PCM stream".into()); }
    let mut reader = BufReader::new(file);
    let mut out = BufWriter::new(io::stdout().lock());
    let mut bytes = vec![0u8; 16000 * 2]; // one second per push; bounded audio memory
    while remaining > 0 {
        let n = remaining.min(bytes.len() as u64) as usize;
        reader.read_exact(&mut bytes[..n]).map_err(|e| e.to_string())?;
        remaining -= n as u64;
        let pcm: Vec<f32> = bytes[..n].chunks_exact(2).map(|p| i16::from_le_bytes([p[0],p[1]]) as f32 / 32768.0).collect();
        tx.push(&pcm);
        while let Some(words) = tx.next() { emit(&mut out, words).map_err(|e| e.to_string())?; }
        writeln!(out, "{{\"type\":\"progress\",\"seconds\":{:.6}}}", tx.position()).map_err(|e| e.to_string())?;
        out.flush().map_err(|e| e.to_string())?;
    }
    tx.finish();
    while let Some(words) = tx.next() { emit(&mut out, words).map_err(|e| e.to_string())?; }
    writeln!(out, "{{\"type\":\"done\",\"seconds\":{:.6}}}", tx.duration()).map_err(|e| e.to_string())?;
    out.flush().map_err(|e| e.to_string())
}
fn main() {
    if let Err(error) = run() { eprintln!("{error}"); std::process::exit(1); }
}
