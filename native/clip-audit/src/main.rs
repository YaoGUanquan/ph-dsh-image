//! stdin: 1–120 consecutive clips, each 8 packed 32×18 grayscale frames.
//! stdout: one JSON object, mean absolute pixel differences in [0,255].
use std::io::{self, Read, Write};

const FRAME: usize = 32 * 18;
const CLIP: usize = FRAME * 8;
const MAX_INPUT: usize = CLIP * 120;

fn difference(a: &[u8], b: &[u8]) -> f64 {
    let sum: u32 = a.iter().zip(b).map(|(&x, &y)| x.abs_diff(y) as u32).sum();
    sum as f64 / a.len() as f64
}

fn audit(input: &[u8]) -> io::Result<String> {
    if !(CLIP..=MAX_INPUT).contains(&input.len()) || input.len() % CLIP != 0 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "expected 1..120 clips of 4608 bytes each",
        ));
    }
    let clips: Vec<_> = input.chunks_exact(CLIP).collect();
    let cuts: Vec<_> = clips
        .windows(2)
        .map(|pair| difference(&pair[0][CLIP - FRAME..], &pair[1][..FRAME]).to_string())
        .collect();
    let mut duplicates = Vec::new();
    'pairs: for (i, a) in clips.iter().enumerate() {
        for (j, b) in clips.iter().enumerate().skip(i + 1) {
            let delta = difference(a, b);
            if delta <= 4.0 {
                duplicates.push(format!("[{i},{j},{delta}]"));
                if duplicates.len() == 100 {
                    break 'pairs;
                }
            }
        }
    }
    Ok(format!(
        r#"{{"version":1,"cuts":[{}],"duplicates":[{}]}}"#,
        cuts.join(","),
        duplicates.join(",")
    ))
}

fn main() -> io::Result<()> {
    let mut bytes = Vec::new();
    io::stdin()
        .lock()
        .take(MAX_INPUT as u64 + 1)
        .read_to_end(&mut bytes)?;
    writeln!(io::stdout().lock(), "{}", audit(&bytes)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validate_size() {
        for size in [0, CLIP - 1, CLIP + 1, MAX_INPUT + CLIP] {
            assert!(audit(&vec![0; size]).is_err());
        }
        assert_eq!(
            audit(&[0; CLIP]).unwrap(),
            r#"{"version":1,"cuts":[],"duplicates":[]}"#
        );
    }

    #[test]
    fn boundaries_and_duplicate_threshold() {
        let mut frames = vec![0; CLIP * 3];
        frames[CLIP..CLIP * 2].fill(255);
        frames[CLIP * 2..].fill(4);
        frames[CLIP * 2..CLIP * 2 + FRAME].fill(8);
        frames[CLIP * 3 - FRAME..].fill(0);
        assert_eq!(
            audit(&frames).unwrap(),
            r#"{"version":1,"cuts":[255,247],"duplicates":[[0,2,4]]}"#
        );
        frames[CLIP * 3 - 1] += 1;
        assert!(audit(&frames).unwrap().ends_with(r#""duplicates":[]}"#));
    }

    #[test]
    fn report_bound_does_not_truncate_cuts() {
        let result = audit(&vec![0; MAX_INPUT]).unwrap();
        assert!(result.contains(&format!("\"cuts\":[{}0]", "0,".repeat(118))));
        assert!(result.ends_with("[0,100,0]]}"));
    }
}
