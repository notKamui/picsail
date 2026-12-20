import pkg from '../package.json' with { type: 'json' }

process.env.PICSAIL_VERSION = pkg.version
