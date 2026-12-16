import {getCache} from '@vercel/functions';
import {galaxyHandler} from '../server/galaxy-links.js';
import {withTvSignal} from '../server/tv-signal.js';
export default withTvSignal(galaxyHandler(),getCache({namespace:'sonexo-tv-v1'}));
