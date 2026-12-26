import mongoose, {Schema, Document} from "mongoose";

export interface IUser extends Document {
    githubId: string;
    name?: string;
    username: string;
    email: string;
    avatar_url: string;
    repos_url: string;
    repositoryCount?: number;
    location?: string;
    bio?: string;
    isAdmin: boolean;
    blocked: boolean;
    authProvider: "github" | "local";
    passwordHash?: string;
    plan?: mongoose.Types.ObjectId;
    lastLoginAt?: Date;
    createdAt: Date;
    updatedAt: Date;
}


const UserSchema = new Schema<IUser>({
    githubId: {
        type: String,
        required: true,
        unique: true,
        trim: true
    },
    name: {
        type: String,
        trim: true
    },
    username: {
        type: String,
        required: true,
        unique: true,
        trim: true
    },
    email: {  
        type: String,
        sparse: true, 
        unique: true,
        trim: true
    },
    avatar_url: {
        type: String,
        required: true,
        trim: true
    },
    repos_url: {
        type: String,
        required: true,
        trim: true
    },
    repositoryCount: { type: Number, min: 0 },
    location: {
        type: String,
        trim: true
    },
    bio: {
        type: String,
        trim: true
    },
    isAdmin: {
        type: Boolean,
        default: false,
        required: true
    },
    blocked: {
        type: Boolean,
        default: false,
        required: true
    },
    authProvider: {
        type: String,
        enum: ["github", "local"],
        default: "github",
        required: true
    },
    passwordHash: {
        type: String,
        select: false
    },
    plan: {
        type: Schema.Types.ObjectId,
        ref: 'Plan'
    },
    lastLoginAt: {
        type: Date
    },
    createdAt: {
        type: Date,
        default: Date.now
    },
    updatedAt: {
        type: Date,
        default: Date.now
    }
}, {timestamps: false});



const User = mongoose.model<IUser>('User', UserSchema);

export default User
