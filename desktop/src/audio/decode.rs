//! Incremental native decoding. Pass the actual file or cursor (including
//! byte length) to Symphonia so MP4 files with a trailing moov can seek.
use rodio::{source::SeekError, Source};
use std::time::Duration;
use symphonia::{
    core::{
        audio::SampleBuffer,
        codecs::Decoder,
        errors::Error,
        formats::{FormatOptions, FormatReader, SeekMode, SeekTo},
        io::{MediaSource, MediaSourceStream},
        probe::Hint,
        units::TimeBase,
    },
    default::{get_codecs, get_probe},
};

pub(super) struct Stream {
    format: Box<dyn FormatReader>,
    decoder: Box<dyn Decoder>,
    id: u32,
    base: Option<TimeBase>,
    duration: Option<Duration>,
    buffer: Option<SampleBuffer<i16>>,
    offset: usize,
    rate: u32,
    channels: u16,
}

impl Stream {
    pub(super) fn open(file: impl MediaSource + 'static) -> Result<Self, String> {
        let source = MediaSourceStream::new(Box::new(file), Default::default());
        let options = FormatOptions {
            enable_gapless: true,
            ..Default::default()
        };
        let format = get_probe()
            .format(&Hint::new(), source, &options, &Default::default())
            .map_err(|e| e.to_string())?
            .format;
        let (id, params, decoder) = format
            .tracks()
            .iter()
            .find_map(|t| {
                get_codecs()
                    .make(&t.codec_params, &Default::default())
                    .ok()
                    .map(|d| (t.id, &t.codec_params, d))
            })
            .ok_or("Unsupported recording")?;
        let base = params.time_base;
        let duration = base.zip(params.n_frames).and_then(|(base, n)| {
            let t = base.calc_time(n);
            Duration::try_from_secs_f64(t.seconds as f64 + t.frac).ok()
        });
        let mut stream = Self {
            format,
            decoder,
            id,
            base,
            duration,
            buffer: None,
            offset: 0,
            rate: 0,
            channels: 0,
        };
        stream.fill(0).ok_or("Missing audio data")?;
        Ok(stream)
    }

    fn fill(&mut self, target: u64) -> Option<()> {
        let mut failures = 0;
        loop {
            let packet = self.format.next_packet().ok()?;
            if packet.track_id() != self.id {
                continue;
            }
            let data = match self.decoder.decode(&packet) {
                Ok(data) => data,
                Err(Error::DecodeError(_)) if failures < 3 => {
                    failures += 1;
                    continue;
                }
                Err(_) => return None,
            };
            let spec = *data.spec();
            let count = spec.channels.count() as u16;
            if !(1..=8).contains(&count)
                || !(8000..=192000).contains(&spec.rate)
                || (self.rate != 0 && (self.rate != spec.rate || self.channels != count))
            {
                return None;
            }
            self.rate = spec.rate;
            self.channels = count;
            let missing = target.saturating_sub(packet.ts());
            let skip = if let Some(base) = self.base {
                let t = base.calc_time(missing);
                ((t.seconds as f64 + t.frac) * self.rate as f64).round() as usize
            } else {
                missing as usize
            };
            if data.frames() <= skip {
                continue;
            }
            let samples = data.frames().checked_mul(count as usize)?;
            if samples > 4 * 1024 * 1024 {
                return None;
            }
            if self.buffer.as_ref().is_none_or(|b| b.capacity() < samples) {
                self.buffer = Some(SampleBuffer::new(data.frames() as u64, spec));
            }
            self.buffer.as_mut()?.copy_interleaved_ref(data);
            self.offset = skip * count as usize;
            return Some(());
        }
    }
}

impl Iterator for Stream {
    type Item = i16;
    fn next(&mut self) -> Option<i16> {
        if self.offset >= self.buffer.as_ref()?.len() {
            self.fill(0)?;
        }
        let sample = *self.buffer.as_ref()?.samples().get(self.offset)?;
        self.offset += 1;
        Some(sample)
    }
}

impl Source for Stream {
    fn channels(&self) -> u16 {
        self.channels
    }
    fn sample_rate(&self) -> u32 {
        self.rate
    }
    fn total_duration(&self) -> Option<Duration> {
        self.duration
    }
    fn current_frame_len(&self) -> Option<usize> {
        None
    }
    fn try_seek(&mut self, pos: Duration) -> Result<(), SeekError> {
        let pos = self
            .duration
            .map_or(pos, |d| pos.min(d.saturating_sub(Duration::from_millis(1))));
        let to = SeekTo::Time {
            time: pos.as_secs_f64().into(),
            track_id: Some(self.id),
        };
        let moved = self
            .format
            .seek(SeekMode::Accurate, to)
            .map_err(|e| SeekError::Other(Box::new(e)))?;
        self.decoder.reset();
        let channel = self.offset % self.channels as usize;
        self.fill(moved.required_ts).ok_or_else(|| {
            SeekError::Other(Box::new(std::io::Error::other("Cannot position audio")))
        })?;
        self.offset += channel;
        Ok(())
    }
}
