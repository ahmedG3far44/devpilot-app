import crypto from "crypto";
import mongoose, {Document, Schema} from "mongoose";


export interface IEnvironment {
    id?: string;
    key: string;
    value: string;
}

export interface IProjectStats {
    requests?: number;
    bytes?: number;
    size_bytes?: number;
    updated_at?: Date;
}

export type ProjectStatus = 'active' | 'failed' | 'stopped' | 'pending';
export type PackageManager = 'n/a' | 'npm' | 'pnpm' | 'yarn' | 'bun';
export type ProjectTypes = 'express' | 'nest' | 'next' | 'react' | 'static';

export interface IProject extends Document<mongoose.Types.ObjectId> {
    name: string;
    clone_url: string;
    branch: string;
    port?: number;
    typescript?: boolean;
    type: ProjectTypes;
    run_script?: string;
    build_script?: string;
    package_manager?: PackageManager;
    main_dir: string;
    status: ProjectStatus;
    is_deployed: boolean;
    environments: IEnvironment[];
    user?: mongoose.Types.ObjectId;
    command: string;
    username: string;
    production_url: string;
    version?: string;
    machine?: mongoose.Types.ObjectId;
    auto_deploy: boolean;
    webhook_secret: string;
    webhook_verified_at?: Date;
    last_commit_sha?: string;
    last_deployed_at?: Date;
    deploying?: boolean;
    stats?: IProjectStats;
    created_at?: Date;
    updated_at?: Date;
}

const EnvironmentSchema = new Schema<IEnvironment>({
    id: {
        type: String,
        required: false
    },
    key: {
        type: String,
        required: true,
        trim: true
    },
    value: {
        type: String,
        required: true,
        trim: true
    }
}, {_id: false});


const StatsSchema = new Schema<IProjectStats>({
    requests: {type: Number, default: 0},
    bytes: {type: Number, default: 0},
    size_bytes: {type: Number, default: 0},
    updated_at: {type: Date}
}, {_id: false});

const ProjectSchema = new Schema<IProject>({
    name: {
        type: String,
        required: true,
        trim: true
    },
    clone_url: {
        type: String,
        required: true,
        trim: true
    },
    branch: {
        type: String,
        required: true,
        trim: true,
        default: 'main'
    },
    port: {
        type: Number,
        min: 4000,
        max: 65535,
        default: 6000
    },
    typescript: {
        type: Boolean,
        default: false,
        required: true
    },
    type: {
        type: String,
        enum: [
            'express',
            'nest',
            'next',
            'react',
            'static'
        ],
        required: true
    },
    build_script: {
        type: String,
        required: true,
        default: 'n/a',
        trim: true
    },
    package_manager: {
        type: String,
        enum: [
            'n/a', 'npm', 'pnpm', 'yarn', 'bun'
        ],
        default: 'n/a',
        required: true
    },
    run_script: {
        type: String,
        required: true,
        default: 'n/a',
        trim: true
    },
    main_dir: {
        type: String,
        required: true,
        trim: true
    },
    status: {
        type: String,
        enum: [
            'active', 'failed', 'stopped', 'pending'
        ],
        default: 'stopped',
        required: true
    },
    is_deployed: {
        type: Boolean,
        default: false,
        required: true
    },
    environments: {
        type: [EnvironmentSchema],
        default: []
    },
    user: {
        type: Schema.Types.ObjectId,
        ref: 'User'
    },
    command: {
        type: String,
        required: true,
        trim: true
    },
    username: {
        type: String,
        required: true,
        trim: true
    },
    version: {
        type: String,
        required: true,
        default: 'v1.0.0',
        trim: true
    },
    production_url: {
        type: String,
        required: true,
        trim: true
    },
    machine: {
        type: Schema.Types.ObjectId,
        ref: 'Machine'
    },
    auto_deploy: {
        type: Boolean,
        default: false
    },
    webhook_secret: {
        type: String,
        required: true,
        default: () => crypto.randomBytes(24).toString('hex')
    },
    webhook_verified_at: {
        type: Date
    },
    last_commit_sha: {
        type: String,
        trim: true
    },
    last_deployed_at: {
        type: Date
    },
    deploying: {
        type: Boolean,
        default: false
    },
    stats: {
        type: StatsSchema
    }
}, {timestamps: true});

ProjectSchema.index({username: 1, name: 1}, {unique: true});


const Project = mongoose.model<IProject>('Project', ProjectSchema);

export default Project
