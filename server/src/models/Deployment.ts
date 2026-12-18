import mongoose, {Document, Schema} from "mongoose";

export interface IAuthor {
    name: string;
    email: string;
    date: string;
    avatar_url: string;
}


export interface ICommit extends Document<mongoose.Types.ObjectId> {
    sha: string;
    author: IAuthor;
    commit_date: Date;
    message: string;
}

export type DeploymentStatus = 'success' | 'failed' | 'pending';
export type DeploymentTrigger = 'manual' | 'redeploy' | 'webhook' | 'env-sync';

export interface IDeployment extends Document<mongoose.Types.ObjectId> {
    project?: mongoose.Types.ObjectId;
    project_name: string;
    version: string;
    status: DeploymentStatus;
    last_commit?: ICommit;
    commit_sha?: string;
    branch?: string;
    trigger: DeploymentTrigger;
    username?: string;
    user?: mongoose.Types.ObjectId;
    duration_ms?: number;
    logs?: string;
    error?: string;
    created_at?: Date;
    updated_at?: Date;
}


const AuthorSchema = new Schema<IAuthor>({
    name: {
        type: String,
        required: true,
        trim: true
    },
    email: {
        type: String,
        required: true,
        trim: true
    },
    date: {
        type: String,
        required: true,
        trim: true
    },
    avatar_url: {
        type: String,
        required: true,
        trim: true
    }
}, {timestamps: false});

const CommitSchema = new Schema<ICommit>({
    sha: {
        type: String,
        required: true,
        trim: true
    },
    author: {
        type: AuthorSchema,
        required: true
    },
    commit_date: {
        type: Date,
        required: true
    },
    message: {
        type: String,
        required: true,
        trim: true
    }
}, {timestamps: false});


const DeploymentSchema = new Schema<IDeployment>({
    project: {
        type: Schema.Types.ObjectId,
        ref: 'Project'
    },
    project_name: {
        type: String,
        required: true,
        trim: true
    },
    version: {
        type: String,
        required: true,
        trim: true,
        default: 'v1.0.0'
    },

    status: {
        type: String,
        enum: [
            'success', 'failed', 'pending'
        ],
        required: true
    },
    last_commit: {
        type: CommitSchema
    },
    commit_sha: {
        type: String,
        trim: true
    },
    branch: {
        type: String,
        trim: true
    },
    trigger: {
        type: String,
        enum: ['manual', 'redeploy', 'webhook', 'env-sync'],
        default: 'manual'
    },
    username: {
        type: String,
        trim: true
    },
    user: {
        type: Schema.Types.ObjectId,
        ref: 'User'
    },
    duration_ms: {
        type: Number
    },
    logs: {
        type: String
    },
    error: {
        type: String
    }
}, {timestamps: true});

DeploymentSchema.index({project: 1, createdAt: -1});
DeploymentSchema.index({project_name: 1, createdAt: -1});


const Deployment = mongoose.model<IDeployment>('Deployment', DeploymentSchema);

DeploymentSchema.pre('save', function (next) {
    this.updated_at = new Date();
    next();
});


export default Deployment
