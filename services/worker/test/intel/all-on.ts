// These tests are of parts that a release may still have switched off in config/intelligence.json.
import { on } from '../../../../config/intelligence.json';

Object.assign(on, { readings: true, analyst: true, shadow: true, alerts: true });
