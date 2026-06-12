const providersRepo = {
    async load() {
        return dbGet('providers');
    },
    async save(value) {
        return dbSet('providers', value);
    }
};

const presetsRepo = {
    async load() {
        return dbGet('presets');
    },
    async save(value) {
        return dbSet('presets', value);
    }
};

const genTemplatesRepo = {
    async load() {
        return dbGet('genTemplates');
    },
    async save(value) {
        return dbSet('genTemplates', value);
    }
};

const sessionsRepo = {
    async load() {
        return dbGet('sessions');
    },
    async save(value) {
        return dbSet('sessions', value);
    }
};

const favoritesRepo = {
    async load() {
        return dbGet('favorites');
    },
    async save(value) {
        return dbSet('favorites', value);
    }
};
